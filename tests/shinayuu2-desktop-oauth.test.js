'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { desktopOAuthPackage } = require('../tools/desktop-oauth-package');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sy-google-'));
process.env.MUSIC_SOURCE_CONFIG_FILE = path.join(root,'settings.json');
process.env.SPOTIFY_TOKEN_FILE = path.join(root,'spotify.json');
process.env.YOUTUBE_TOKEN_FILE = path.join(root,'youtube.json');
process.env.YOUTUBE_DEVICE_TOKEN_FILE = path.join(root,'device.json');
for (const k of ['YOUTUBE_CLIENT_ID','YOUTUBE_CLIENT_SECRET','YOUTUBE_REDIRECT_URI']) delete process.env[k];
const api = require('../music-providers');
const pkg = require('../package.json');
const origin = 'http://127.0.0.1:49501';
const tokenUrl = 'https://oauth2.googleapis.com/token';
const tokenFile = process.env.YOUTUBE_TOKEN_FILE;
const callback = state => api.completeYouTubeLogin({state, code:'synthetic-code'});
const tokenResponse = () => Response.json({access_token:'test-access',expires_in:3600});
const profileResponse = () => Response.json({items:[{id:'channel',snippet:{title:'Account'}}]});
test.beforeEach(() => {
  api.clearYouTubeToken();
  fs.rmSync(process.env.MUSIC_SOURCE_CONFIG_FILE,{force:true});
  delete process.env.YOUTUBE_CLIENT_SECRET;
});
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));

test('Desktop OAuth provisioning is explicit and changes only the packaged manifest',()=>{
  const source = fs.readFileSync(path.join(__dirname,'../package.json'));
  const env = {YOUTUBE_CLIENT_SECRET:'unit-test-key'};
  assert.equal(desktopOAuthPackage(source,env),source);
  const manifest = JSON.parse(desktopOAuthPackage(source,{...env,SHINAYUU_BUNDLE_DESKTOP_OAUTH:'1'}));
  assert.equal(manifest.shinayuu.youtube.oauthClientSecret,'unit-test-key');
  assert.equal(manifest.shinayuu.youtube.oauthClientId,pkg.shinayuu.youtube.oauthClientId);
  assert.equal(pkg.shinayuu.youtube.oauthClientSecret,'');
  assert.throws(()=>desktopOAuthPackage(source,{SHINAYUU_BUNDLE_DESKTOP_OAUTH:'1'}));
});

test('Google login uses the configured desktop client, loopback, PKCE and single-use state',async()=>{
  const savedFetch=global.fetch;
  process.env.YOUTUBE_CLIENT_SECRET='unit-test-key';
  try {
    const result=api.updateProviderConfig({spotifyMarket:'VN'});
    assert(!JSON.stringify(result).includes('unit-test-key'));
    assert(!fs.readFileSync(process.env.MUSIC_SOURCE_CONFIG_FILE,'utf8').includes('unit-test-key'));
    const login=await api.beginYouTubeLogin(origin);
    const uri=new URL(login.authUrl);
    assert.equal(uri.origin,'https://accounts.google.com');
    assert.equal(uri.searchParams.get('client_id'),pkg.shinayuu.youtube.oauthClientId);
    assert.equal(uri.searchParams.get('code_challenge_method'),'S256');
    assert.equal(uri.searchParams.get('redirect_uri'),origin+'/api/youtube/callback');
    assert(!uri.searchParams.has('client_secret'));
    let exchanges=0;
    global.fetch=async(url,options)=>{
      if (String(url)==='https://oauth2.googleapis.com/token') {
        exchanges++;
        const body=options.body;
        assert.equal(body.get('client_secret'),'unit-test-key');
        assert.equal(body.get('client_id'),uri.searchParams.get('client_id'));
        assert.equal(body.get('redirect_uri'),login.redirectUri);
        const proof=createHash('sha256').update(body.get('code_verifier')).digest('base64url');
        assert.equal(proof,uri.searchParams.get('code_challenge'));
        return Response.json({access_token:'unit-token',expires_in:3600});
      }
      return Response.json({items:[{id:'test',snippet:{title:'Account'}}]});
    };
    const returned={state:login.state,code:'test-code'};
    assert.equal((await api.completeYouTubeLogin(returned)).ok,true);
    await assert.rejects(api.completeYouTubeLogin(returned),/STATE_INVALID/);
    assert.equal(exchanges,1);
  } finally {
    global.fetch=savedFetch;
    delete process.env.YOUTUBE_CLIENT_SECRET;
  }
});

test('Client changes during login cancel the pending exchange and never reuse a mismatched key',async()=>{
  const login=await api.beginYouTubeLogin(origin);
  api.updateProviderConfig({youtubeClientId:'first',youtubeClientSecret:'test-value'});
  await assert.rejects(api.completeYouTubeLogin({state:login.state,code:'test'}),/CLIENT_CHANGED|STATE_INVALID/);
  api.updateProviderConfig({youtubeClientId:'first',youtubeClientSecret:''});
  assert.equal(api.providerConfig().youtubeClientSecret,'test-value');
  api.updateProviderConfig({youtubeClientId:'second'});
  assert.equal(api.providerConfig().youtubeClientSecret,'');
});

test('ID-only PKCE login waits for its own callback, including during account switching', async t => {
  const fetch = t.mock.method(global, 'fetch', async url => url === tokenUrl ? tokenResponse() : profileResponse());
  const first = await api.beginYouTubeLogin(origin);
  assert.equal(first.pending, true);
  const result = await callback(first.state);
  assert.equal(fetch.mock.calls[0].arguments[1].body.has('client_secret'), false);
  assert.equal(result.status.userId, 'channel');
  assert(!JSON.stringify(result).includes('test-access'));
  const second = await api.beginYouTubeLogin(origin);
  assert.equal((await api.youtubeLoginResult(second.state)).complete, false);
  assert.equal((await api.youtubeLoginResult('unknown')).ok, false);
  assert.equal(fetch.mock.callCount(), 2, 'polling must not query the previous account');
  await assert.rejects(api.completeYouTubeLogin({state:first.state,error:'access_denied'}), /STATE_INVALID/);
  assert.equal((await api.youtubeLoginResult(first.state)).ok, true);
  await assert.rejects(api.completeYouTubeLogin({state:second.state,error:'access_denied'}), /access_denied/);
  const denied = await api.youtubeLoginResult(second.state);
  assert.equal(denied.complete, true);
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'access_denied');
});

test('Google exchange failures terminate polling without returning provider diagnostics or secrets', async t => {
  const cases = [
    [400, {error:'invalid_request',error_description:'client_secret is missing.'}, 'YOUTUBE_CLIENT_SECRET_REQUIRED'],
    [401, {error:'invalid_client',error_description:'bad test-secret'}, 'YOUTUBE_OAUTH_CLIENT_INVALID'],
    [200, {}, 'YOUTUBE_OAUTH_TOKEN_INVALID'],
    [200, {access_token:'  '}, 'YOUTUBE_OAUTH_TOKEN_INVALID'],
    [200, {access_token:'test-access',expires_in:0}, 'YOUTUBE_OAUTH_TOKEN_INVALID'],
    [502, {error:'unexpected',error_description:'test-secret'}, 'YOUTUBE_OAUTH_REQUEST_FAILED'],
  ];
  for (const [status, body, message] of cases) {
    if (status === 401) process.env.YOUTUBE_CLIENT_SECRET = 'test-secret';
    const fetch = t.mock.method(global, 'fetch', async () => Response.json(body, {status}));
    const {state} = await api.beginYouTubeLogin(origin);
    await assert.rejects(callback(state), {message});
    const result = await api.youtubeLoginResult(state);
    assert.equal(result.complete, true);
    assert.equal(result.ok, false);
    assert.equal(result.error, message);
    assert(!JSON.stringify(result).includes('test-secret'));
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(fs.existsSync(tokenFile), false);
    fetch.mock.restore();
  }
});

test('profile rejection fails sign-in while temporary profile failures keep the account connected', async t => {
  let status = 401;
  t.mock.method(global, 'fetch', async url => url === tokenUrl ? tokenResponse() : Response.json({error:{message:'test-access'}}, {status}));
  const rejected = await api.beginYouTubeLogin(origin);
  await assert.rejects(callback(rejected.state), {status:401});
  assert.equal((await api.youtubeLoginResult(rejected.state)).ok, false);
  assert.equal(fs.existsSync(tokenFile), false);
  status = 503;
  const connected = await callback((await api.beginYouTubeLogin(origin)).state);
  assert.equal(connected.status.loggedIn, true);
  assert.equal(connected.status.profilePending, true);
  assert(!JSON.stringify(connected).includes('test-access'));
  assert.equal(fs.existsSync(tokenFile), true);
  status = 401;
  assert.equal((await api.youtubeLoginStatus()).reauthRequired, true);
  assert.equal(fs.existsSync(tokenFile), false);
});

test('a token storage error is visible to both the callback and the poller', async t => {
  t.mock.method(global, 'fetch', async url => url === tokenUrl ? tokenResponse() : profileResponse());
  t.mock.method(fs, 'writeFileSync', () => { throw new Error('simulated disk failure'); });
  t.mock.method(console, 'warn', () => {});
  const {state} = await api.beginYouTubeLogin(origin);
  await assert.rejects(callback(state), /YOUTUBE_TOKEN_SAVE_FAILED/);
  const result = await api.youtubeLoginResult(state);
  assert.equal(result.complete, true);
  assert.equal(result.error, 'YOUTUBE_TOKEN_SAVE_FAILED');
});

test('logout cancels both a delayed authorization code exchange and a delayed refresh', async t => {
  let resume;
  t.mock.method(global, 'fetch', async url => url === tokenUrl ? new Promise(resolve => { resume = resolve; }) : profileResponse());
  const {state} = await api.beginYouTubeLogin(origin);
  const exchange = callback(state);
  api.clearYouTubeToken();
  resume(tokenResponse());
  await assert.rejects(exchange, /STATE_INVALID/);
  assert.equal(fs.existsSync(tokenFile), false);
  fs.writeFileSync(tokenFile, JSON.stringify({refresh_token:'test-refresh'}));
  const refresh = api.youtubeLoginStatus();
  api.clearYouTubeToken();
  resume(tokenResponse());
  assert.equal((await refresh).loggedIn, false);
  assert.equal(fs.existsSync(tokenFile), false);
});

test('refresh retries transient failures but drops revoked credentials without cancelling a new login', async t => {
  fs.writeFileSync(tokenFile, JSON.stringify({refresh_token:'test-refresh'}));
  const {state} = await api.beginYouTubeLogin(origin);
  let revoked = false;
  const fetch = t.mock.method(global, 'fetch', async () => revoked
    ? Response.json({error:'invalid_grant'}, {status:400})
    : Response.json({}, {status:503}));
  const transient = await api.youtubeLoginStatus();
  assert.equal(transient.reauthRequired, false);
  assert.equal(transient.message, 'YOUTUBE_OAUTH_REQUEST_FAILED');
  assert.equal(fs.existsSync(tokenFile), true);
  revoked = true;
  const checks = await Promise.all([api.youtubeLoginStatus(), api.youtubeLoginStatus()]);
  assert(checks.every(status => !status.loggedIn && status.reauthRequired));
  assert.equal((await api.youtubeLoginStatus()).reauthRequired, true);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(fs.existsSync(tokenFile), false);
  assert.equal((await api.youtubeLoginResult(state)).complete, false);
});

test('a delayed refresh cannot replace a newly connected account or report a false logout', async t => {
  fs.writeFileSync(tokenFile, JSON.stringify({refresh_token:'old-refresh'}));
  let resume;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url !== tokenUrl) return profileResponse();
    if (options.body.get('grant_type') === 'refresh_token') return new Promise(resolve => { resume = resolve; });
    return tokenResponse();
  });
  const previous = api.youtubeLoginStatus();
  const connected = await callback((await api.beginYouTubeLogin(origin)).state);
  assert.equal(connected.status.loggedIn, true);
  resume(Response.json({access_token:'old-account',expires_in:3600}));
  assert.equal((await previous).userId, 'channel');
  const stored = JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
  assert.equal(stored.access_token, 'test-access');
  assert(!stored.refresh_token);
});

test('renderer surfaces a terminal credential error without treating an existing account as success', async () => {
  const status = {};
  const context = {
    document: {getElementById: id => id === 'qr-status' ? status : null},
    window: {open() {}}, localizeUiMessage: value => value, setTimeout: resolve => resolve(),
    loginProvider:'youtube', youtubeLoginStatus:{loggedIn:true}, spotifyLoginStatus:{},
    apiJson: async url => url.includes('/start')
      ? {ok:true, state:'test-state', authUrl:'https://example.invalid/', pending:true}
      : {ok:false, complete:true, error:'YOUTUBE_CLIENT_SECRET_REQUIRED'},
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/js/modules/08-account/03-login-modal-flows.js'),'utf8'), context);
  context.providerConfigSnapshot = {__loaded:true, youtubeConfigured:true};
  const result = await context.beginProviderLogin('youtube');
  assert.equal(result.error, 'YOUTUBE_CLIENT_SECRET_REQUIRED');
  assert.equal(context.providerConfigOpen, true);
  assert.equal(status.className, 'fail');
  assert.match(status.textContent, /Client Secret/);
});
