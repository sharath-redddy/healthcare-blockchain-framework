// Run locally against the intended database. Keep this output private.
const { review } = require('../services/ipfs/uploadJournal');
console.log('Review only. A missing CID means the upload outcome is unknown. No objects will be deleted.');
console.table(review());
