/** Historical command entry point; all future writes use the guarded D1 publisher. */
if(!process.argv.includes('--manifest'))process.argv.push('--manifest','content/seo-readiness/manifest.json');
if(!process.argv.includes('--review'))process.argv.push('--review','docs/seo-readiness/CONTENT-REVIEW.json');
await import('./release-d1-content.ts');
export {};
