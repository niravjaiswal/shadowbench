// Imported first by every entry point. ES modules evaluate imports before the importing
// module's body, so loading .env here (rather than at the top of index.ts) guarantees
// provider config sees it.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
