#!/usr/bin/env node
// Local / Server-Side CLI Script: Create Initial Hospital Administrator
// Usage:
//   npm run create-admin
//   OR
//   node src/scripts/createAdmin.js --name "Admin Name" --email "admin@hospital.local"

const readline = require('readline');
const { hash } = require('@node-rs/argon2');
const { getDb } = require('../database/db');
const userService = require('../services/userService');
const { validateEmail, validatePasswordStrength } = require('../services/authService');
const { ROLES } = require('../constants/roles');
const { auditService, AUDIT_ACTIONS, AUDIT_RESULTS } = require('../services/auditService');

const ARGON2_CONFIG = {
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
};

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--name' && args[i + 1]) {
      parsed.name = args[++i];
    } else if (args[i] === '--email' && args[i + 1]) {
      parsed.email = args[++i];
    } else if (args[i] === '--password' && args[i + 1]) {
      parsed.password = args[++i];
    } else if (args[i] === '--confirm-password' && args[i + 1]) {
      parsed.confirmPassword = args[++i];
    }
  }
  return parsed;
}

function prompt(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer.trim()));
  });
}

async function run(explicitOptions = {}) {
  console.log('================================================================');
  console.log(' Healthcare Blockchain Framework — Server-Side Admin Bootstrap');
  console.log('================================================================\n');

  const cliArgs = parseArgs();
  let name = explicitOptions.name || cliArgs.name;
  let email = explicitOptions.email || cliArgs.email;
  let password = explicitOptions.password || cliArgs.password;
  let confirmPassword = explicitOptions.confirmPassword || cliArgs.confirmPassword || password;

  if (!name || !email || !password) {
    let hidden = false;
    const output = new (require('node:stream').Writable)({
      write(chunk, encoding, done) {
        if (!hidden) process.stdout.write(chunk, encoding);
        done();
      },
    });
    const rl = readline.createInterface({ input: process.stdin, output, terminal: !!process.stdin.isTTY });
    async function secret(label) {
      process.stdout.write(label);
      hidden = true;
      try { return await prompt(rl, ''); }
      finally { hidden = false; process.stdout.write('\n'); }
    }

    try {
      if (!name) name = await prompt(rl, 'Name: ');
      if (!email) email = await prompt(rl, 'Email: ');
      if (!password) password = await secret('Password: ');
      if (!confirmPassword) confirmPassword = await secret('Confirm Password: ');
    } finally {
      rl.close();
    }
  } else if (!confirmPassword) {
    confirmPassword = password;
  }

  // 1. Validation
  if (!name || !name.trim()) {
    console.error('\n❌ Error: Name is required.');
    process.exit(1);
  }

  const emailErr = validateEmail(email);
  if (emailErr) {
    console.error(`\n❌ Error: ${emailErr}`);
    process.exit(1);
  }

  if (password !== confirmPassword) {
    console.error('\n❌ Error: Password and Confirm Password do not match.');
    process.exit(1);
  }

  const passwordErr = validatePasswordStrength(password);
  if (passwordErr) {
    console.error(`\n❌ Error: ${passwordErr}`);
    process.exit(1);
  }

  const normalizedEmail = email.trim().toLowerCase();

  // 2. Check for existing user with this email
  const existingUser = userService.getUserByEmail(normalizedEmail);
  if (existingUser) {
    console.error(`\n❌ Error: User with email "${normalizedEmail}" is already registered.`);
    process.exit(1);
  }

  try {
    // 3. Hash with Argon2id
    const passwordHash = await hash(password, ARGON2_CONFIG);

    // 4. Create HOSPITAL_ADMIN
    const admin = userService.createUser({
      name: name.trim(),
      role: ROLES.HOSPITAL_ADMIN,
      email: normalizedEmail,
      passwordHash,
    });

    // 5. Audit log
    auditService.logEvent({
      action: AUDIT_ACTIONS.ADMIN_USER_CREATED,
      actorId: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      result: AUDIT_RESULTS.SUCCESS,
      details: `Hospital Administrator provisioned via server-side CLI bootstrap (${normalizedEmail})`,
    });

    console.log('\n✓ Administrator created successfully.');
    console.log('✓ Password protected with Argon2id.');
    console.log(`✓ Email: ${normalizedEmail}`);
    console.log('✓ You may now sign in through the Administrator Portal.\n');
    return admin;
  } catch (err) {
    console.error(`\n❌ Error creating administrator: ${err.message}`);
    process.exit(1);
  }
}

if (require.main === module) {
  run();
}

module.exports = { run };
