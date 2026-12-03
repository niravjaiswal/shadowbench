// Re-seed demo models, suites and heuristic shadow prompts.  `npm run seed -- --force`
import './env.ts';
import { seedAll } from './seed.ts';

const created = await seedAll({ force: process.argv.includes('--force') });
console.log(created.length ? `Seeded: ${created.join(', ')}` : 'Nothing to seed (use --force to reset demo suites).');
