import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// Load the single source-of-truth OpenAPI spec from the project root
const spec = require('../../openapi.json');

export default spec;
