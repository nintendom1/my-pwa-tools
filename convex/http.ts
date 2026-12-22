import { httpRouter } from 'convex/server';
import { download, preflight, PREFIX } from './files';
import { notAllowed, serve } from './mcp';
import { authorize, RESOURCE_METADATA, resourceMetadata, serverMetadata, token } from './oauth';

const http = httpRouter();

http.route({ pathPrefix: PREFIX, method: 'GET', handler: download });
http.route({ pathPrefix: PREFIX, method: 'OPTIONS', handler: preflight });

http.route({ path: '/mcp', method: 'POST', handler: serve });
http.route({ path: '/mcp', method: 'GET', handler: notAllowed });
http.route({ path: '/mcp', method: 'DELETE', handler: notAllowed });

http.route({ path: RESOURCE_METADATA, method: 'GET', handler: resourceMetadata });
http.route({
  path: '/.well-known/oauth-authorization-server',
  method: 'GET',
  handler: serverMetadata,
});
http.route({ path: '/oauth/authorize', method: 'GET', handler: authorize });
http.route({ path: '/oauth/token', method: 'POST', handler: token });

export default http;
