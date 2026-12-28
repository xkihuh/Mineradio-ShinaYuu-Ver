'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { desktopOAuthPackage } = require('../tools/desktop-oauth-package');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sy-google-'));
process.env.MUSIC_SOURCE_CONFIG_FILE = path.join(root,'settings.json');
process.env.SPOTIFY_TOKEN_FILE = path.join(root,'spotify.json');
process.env.YOUTUBE_TOKEN_FILE = path.join(root,'youtube.json');
for (const k of ['YOUTUBE_CLIENT_ID','YOUTUBE_CLIENT_SECRET','YOUTUBE_REDIRECT_URI']) delete process.env[k];
const api = require('../music-providers');
const pkg = require('../package.json');
const origin = 'http://127.0.0.1:49501';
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
