// Function do Vercel da ponte MCP (Streamable HTTP em /api/mcp). O deploy usa o bundle api/mcp.js
// (scripts/bundle-api.mjs); este arquivo é só a entrada do empacotamento.
export { default } from '../apps/mcp/api/index';
