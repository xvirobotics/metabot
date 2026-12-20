// Requiring better-sqlite3 alone does not load its native binding.
const db = new (require('better-sqlite3'))(':memory:');
if (db.prepare('SELECT 1 AS value').get().value !== 1) throw new Error('SQLite probe failed');
db.close();
console.log(`Native modules ready: ${process.execPath}, ABI ${process.versions.modules}`);
