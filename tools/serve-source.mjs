// Development entry for a local checkout. Published packages use mcp/server.mjs.
import {serve,version} from '../mcp/runtime.mjs';
import {atlasFetch} from '../mcp/transport.mjs';
import {updater} from '../mcp/updater.mjs';

const sourceVersion=version+'-training.dev';
const updates=updater({installed:sourceVersion,enabled:false});
await serve(updates,atlasFetch,sourceVersion);
