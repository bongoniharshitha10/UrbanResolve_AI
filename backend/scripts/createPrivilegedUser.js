/**
 * UrbanResolve AI — Administrative Privileged User Provisioning Script
 *
 * Usage:
 *   node scripts/createPrivilegedUser.js <name> <email> <password> <role> [phone]
 *
 * Allowed privileged roles:
 *   - 'officer'
 *   - 'field_staff'
 *   - 'admin'
 *
 * Example:
 *   node scripts/createPrivilegedUser.js "Officer Anita" "anita.officer@urbanresolve.gov" "SecurePass123!" officer "9876543210"
 *   node scripts/createPrivilegedUser.js "Tech Ramesh" "ramesh.tech@urbanresolve.gov" "SecurePass123!" field_staff "9876543211"
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');

const ALLOWED_PRIVILEGED_ROLES = ['officer', 'field_staff', 'admin'];

async function createPrivilegedUser() {
  const args = process.argv.slice(2);

  if (args.length < 4) {
    console.error('\n❌ Error: Missing required arguments.');
    console.log('\nUsage:');
    console.log('  node scripts/createPrivilegedUser.js <name> <email> <password> <role> [phone]');
    console.log('\nAllowed privileged roles:');
    console.log(`  ${ALLOWED_PRIVILEGED_ROLES.join(', ')}`);
    console.log('\nExample:');
    console.log('  node scripts/createPrivilegedUser.js "Officer Anita" "anita@urbanresolve.gov" "Secret123!" officer\n');
    process.exit(1);
  }

  const [name, email, password, role, phone] = args;

  // Validate role
  if (!ALLOWED_PRIVILEGED_ROLES.includes(role)) {
    console.error(`\n❌ Error: Invalid role "${role}". Allowed privileged roles are: ${ALLOWED_PRIVILEGED_ROLES.join(', ')}\n`);
    process.exit(1);
  }

  // Validate password length
  if (!password || password.length < 6) {
    console.error('\n❌ Error: Password must be at least 6 characters long.\n');
    process.exit(1);
  }

  const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/urbanresolve';

  try {
    await mongoose.connect(mongoUri);
    console.log('Connected to MongoDB database.');

    const cleanEmail = email.trim().toLowerCase();

    // Check if user already exists
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      console.warn(`\n⚠️ Notice: User with email "${cleanEmail}" already exists with role: "${existing.role}".`);
      console.log('Updating role and credentials...');
      existing.name = name.trim();
      existing.password = password; // Will be re-hashed by pre-save hook
      existing.role = role;
      if (phone) existing.phone = phone.trim();
      await existing.save();

      console.log('\n✅ Successfully updated privileged user:');
      console.log(`   ID:    ${existing._id}`);
      console.log(`   Name:  ${existing.name}`);
      console.log(`   Email: ${existing.email}`);
      console.log(`   Role:  ${existing.role}`);
      console.log(`   Phone: ${existing.phone || 'N/A'}\n`);
    } else {
      const newUser = new User({
        name: name.trim(),
        email: cleanEmail,
        password,
        role,
        phone: phone ? phone.trim() : undefined,
      });

      await newUser.save();

      console.log('\n✅ Successfully provisioned privileged user:');
      console.log(`   ID:    ${newUser._id}`);
      console.log(`   Name:  ${newUser.name}`);
      console.log(`   Email: ${newUser.email}`);
      console.log(`   Role:  ${newUser.role}`);
      console.log(`   Phone: ${newUser.phone || 'N/A'}\n`);
    }
  } catch (error) {
    console.error('\n❌ Failed to provision privileged user:', error.message);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

createPrivilegedUser();
