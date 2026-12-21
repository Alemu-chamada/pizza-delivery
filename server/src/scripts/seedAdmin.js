require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Admin = require('../models/Admin.model');
const connectDB = require('../config/db');
const { BCRYPT_SALT_ROUNDS, PRIMARY_ADMIN_EMAIL } = require('../config/constants');

/**
 * Seed an administrator account if one does not already exist.
 * Idempotent: Skips creation if the admin email is already present.
 */
const seedAdmin = async () => {
  const adminEmail = (process.env.ADMIN_EMAIL || PRIMARY_ADMIN_EMAIL).toLowerCase().trim();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@123456';
  const adminName = process.env.ADMIN_NAME || 'System Administrator';

  const existingAdmin = await Admin.findOne({ email: adminEmail });
  if (existingAdmin) {
    if (existingAdmin.email !== adminEmail) {
      existingAdmin.email = adminEmail;
      await existingAdmin.save();
    }
    console.log(`Admin account already exists for ${adminEmail}. Skipping seed.`);
    return existingAdmin;
  }

  // Normalize case-variant match if an unnormalized record exists in DB
  const escaped = adminEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const caseVariantAdmin = await Admin.findOne({ email: new RegExp(`^${escaped}$`, 'i') });
  if (caseVariantAdmin) {
    caseVariantAdmin.email = adminEmail;
    await caseVariantAdmin.save();
    console.log(`Normalized existing admin account email to ${adminEmail}.`);
    return caseVariantAdmin;
  }

  // Migrate legacy dev admin record in-place without duplicating accounts or resetting password
  if (adminEmail === PRIMARY_ADMIN_EMAIL) {
    const legacyAdmin = await Admin.findOne({
      email: { $in: ['admin@pizzaapp.dev', 'admin@mannacrust.com'] },
    });
    if (legacyAdmin) {
      legacyAdmin.email = adminEmail;
      await legacyAdmin.save();
      console.log(`Updated legacy admin account email to ${adminEmail}.`);
      return legacyAdmin;
    }
  }

  const passwordHash = await bcrypt.hash(adminPassword, BCRYPT_SALT_ROUNDS);
  const newAdmin = await Admin.create({
    name: adminName,
    email: adminEmail,
    passwordHash,
    role: 'admin',
  });

  console.log(`Successfully seeded admin account: ${adminEmail}`);
  return newAdmin;
};

// If executed directly from command line
if (require.main === module) {
  (async () => {
    try {
      await connectDB();
      await seedAdmin();
      await mongoose.disconnect();
      console.log('Admin seed process finished.');
      process.exit(0);
    } catch (err) {
      console.error('Error during admin seeding:', err);
      process.exit(1);
    }
  })();
}

module.exports = seedAdmin;
