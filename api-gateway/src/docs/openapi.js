import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// Load full OpenAPI spec from root of api-gateway
const openapi = require('../../openapi.json');

export default openapi;
