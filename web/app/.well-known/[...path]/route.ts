import { auth } from "@/lib/auth";

// OAuth discovery for MCP clients, served by better-auth's MCP plugin:
//   /.well-known/oauth-protected-resource/api/mcp   (RFC 9728)
//   /.well-known/oauth-authorization-server/api/auth (RFC 8414)
//   /.well-known/openid-configuration/api/auth
const handler = (req: Request) => auth.handler(req);
export { handler as GET, handler as HEAD };
