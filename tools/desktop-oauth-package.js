'use strict';

// Explicit opt-in for a Google Desktop app. Installed app credentials are
// recoverable from the installer and patch. Never pass a web-client secret.
const path = require('node:path');
const fs = require('node:fs');

function desktopOAuthPackage(bytes, env = process.env) {
  if (env.SHINAYUU_BUNDLE_DESKTOP_OAUTH !== '1') return bytes;
  const pkg = JSON.parse(bytes.toString('utf8'));
  const youtube = pkg.shinayuu.youtube;
  const id = String(env.YOUTUBE_CLIENT_ID || youtube.oauthClientId || '').trim();
  const secret = String(env.YOUTUBE_CLIENT_SECRET || '').trim();
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id) || !secret) {
    throw new Error('Missing Google Desktop OAuth client ID or secret');
  }
  youtube.oauthClientId = id;
  youtube.oauthClientSecret = secret;
  return Buffer.from(JSON.stringify(pkg, null, 2) + '\n');
}

function configurePackagedOAuth(directory) {
  const file = path.join(directory, 'resources', 'app', 'package.json');
  const source = fs.readFileSync(file);
  const next = desktopOAuthPackage(source);
  if (source !== next) fs.writeFileSync(file, next);
}
module.exports = { desktopOAuthPackage, configurePackagedOAuth };
