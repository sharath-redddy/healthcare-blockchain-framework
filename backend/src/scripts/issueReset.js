// Local operator only. Verify the account owner out-of-band before issuing.
const { requestPasswordReset } = require('../services/authService');
const { createInterface } = require('node:readline/promises');

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Interactive terminal required.');
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const email = await terminal.question('Verified account email: ');
    let issued = false;
    await requestPasswordReset(email, token => {
      issued = true;
      process.stdout.write('Deliver privately within 15 minutes: ' + token + '\n');
    });
    if (!issued) console.error('This account is not eligible for recovery.');
  } finally { terminal.close(); }
}

main().catch(() => { console.error('Unable to issue a reset token.'); process.exitCode = 1; });
