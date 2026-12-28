// The headless browser's own process (28.12, the security pass). On Railway Chromium's sandbox cannot start, so the browser
// is at least not root: server/headless.js starts this file as the image's user "node" (HL_UID), with none of the server's
// keys in its environment, and connects to the browser it launches. It ends when the server closes its input, or with the browser.
// Arguments: the site's page (it must be readable by this user), then Chromium's own arguments.
import fs from 'node:fs';
import {chromium} from 'playwright';

fs.accessSync(process.argv[2],fs.constants.R_OK);
const srv=await chromium.launchServer({...(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{}),args:process.argv.slice(3),host:'127.0.0.1'});   // this machine only; the address ends in a random word
const bye=async()=>{try{await srv.close()}catch(e){} process.exit(0)};
srv.on('close',()=>process.exit(0)); process.on('SIGTERM',bye); process.stdin.on('end',bye).on('error',bye).resume();
process.stdout.write(srv.wsEndpoint()+' '+(process.getuid?process.getuid():-1)+'\n');
