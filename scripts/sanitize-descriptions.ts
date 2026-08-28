#!/usr/bin/env node
/**
 * scripts/sanitize-descriptions.ts
 *
 * One-time migration: clean browser/search/AI DOM contamination from product
 * descriptions stored in MongoDB.
 *
 * Safety:
 *  - Dry-run by default (--apply flag required to write changes)
 *  - Creates a JSON backup before any writes
 *  - Reports records scanned / affected / skipped / errors
 *  - Never destroys the only copy — raw HTML is saved to backup
 *  - Skips records where sanitized == raw (no unnecessary writes)
 *
 * Usage:
 *   npx tsx scripts/sanitize-descriptions.ts             # dry run
 *   npx tsx scripts/sanitize-descriptions.ts --apply     # write changes
 *   npx tsx scripts/sanitize-descriptions.ts --apply --limit 50   # batch
 *
 * After running in dry-run, inspect backup-descriptions-YYYY-MM-DD.json
 * before committing with --apply.
 */

import 'dotenv/config';
import path from 'path';
import fs from 'fs';
import mongoose from 'mongoose';
import { sanitizeCatalogHtml, detectContamination } from '../lib/catalog/html-sanitize';

// ── Parse CLI args ───────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const DRY_RUN = !args.includes('--apply');
const limitArg = args.find((a) => a.startsWith('--limit='));
const BATCH_LIMIT = limitArg ? parseInt(limitArg.split('=')[1], 10) : 0;

// ── Connect to DB ────────────────────────────────────────────────────────────

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error('ERROR: MONGODB_URI not set in environment.');
  process.exit(1);
}

// Inline product schema (avoid importing Next.js-specific module resolution)
const ProductSchema = new mongoose.Schema({
  handle: String,
  title: String,
  description: String,
  vendor: String,
  category: String,
  type: String,
  tags: [String],
  published: Boolean,
  sku: String,
  weight: Number,
  price: Number,
  compareAtPrice: Number,
  inventory: { quantity: Number, policy: String },
  images: [{ url: String, alt: String, position: Number }],
  seoTitle: String,
  seoDescription: String,
  genre: String,
  language: String,
  shiprocketVariantId: String,
  createdAt: { type: Date, default: Date.now },
  isActive: Boolean,
  collectionId: mongoose.Schema.Types.ObjectId,
});

const Product =
  mongoose.models.Product || mongoose.model('Product', ProductSchema);

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`Shiprocket Catalog — Description Sanitization Migration`);
  console.log(`Mode: ${DRY_RUN ? 'DRY RUN (no writes)' : 'APPLY (will write to DB)'}`);
  console.log(`${'='.repeat(60)}\n`);

  await mongoose.connect(MONGODB_URI!);
  console.log('Connected to MongoDB.\n');

  // Fetch all published/active products
  const query = {
    $or: [
      { isActive: true },
      { isActive: { $exists: false }, published: true },
    ],
    description: { $nin: [null, ''] },
  };

  const cursor = Product.find(query).lean().cursor();

  let scanned = 0;
  let contaminated = 0;
  let changed = 0;
  let skipped = 0;
  let errors = 0;

  const backupRecords: unknown[] = [];
  const changedRecords: { id: string; title: string; originalLength: number; sanitizedLength: number; patterns: string[] }[] = [];

  for await (const doc of cursor) {
    if (BATCH_LIMIT > 0 && scanned >= BATCH_LIMIT) break;
    scanned++;

    const raw: string = (doc as any).description || '';
    const report = detectContamination(raw);

    if (!report.isContaminated) continue;

    contaminated++;

    try {
      const sanitized = sanitizeCatalogHtml(raw);

      if (sanitized === raw) {
        skipped++;
        continue;
      }

      // Save backup entry
      backupRecords.push({
        _id: String((doc as any)._id),
        title: (doc as any).title,
        originalDescription: raw,
      });

      changedRecords.push({
        id: String((doc as any)._id),
        title: (doc as any).title || '(untitled)',
        originalLength: raw.length,
        sanitizedLength: sanitized.length,
        patterns: report.patterns,
      });

      if (!DRY_RUN) {
        await Product.updateOne(
          { _id: (doc as any)._id },
          { $set: { description: sanitized } }
        );
        changed++;
      } else {
        changed++; // count as "would change"
      }
    } catch (err) {
      errors++;
      console.error(`  ERROR processing ${(doc as any)._id}: ${err}`);
    }
  }

  // Write backup
  if (backupRecords.length > 0) {
    const today = new Date().toISOString().split('T')[0];
    const backupPath = path.join(process.cwd(), `backup-descriptions-${today}.json`);
    fs.writeFileSync(backupPath, JSON.stringify(backupRecords, null, 2), 'utf-8');
    console.log(`Backup written to: ${backupPath}\n`);
  }

  // Report
  console.log(`${'─'.repeat(50)}`);
  console.log(`Records scanned:     ${scanned}`);
  console.log(`Contaminated found:  ${contaminated}`);
  console.log(`Would change / Changed: ${changed}`);
  console.log(`Skipped (no diff):   ${skipped}`);
  console.log(`Errors:              ${errors}`);
  console.log(`${'─'.repeat(50)}\n`);

  if (changedRecords.length > 0) {
    console.log('Changed records:');
    for (const r of changedRecords) {
      console.log(`  [${r.id}] "${r.title}"`);
      console.log(`    Patterns: ${r.patterns.join(', ')}`);
      console.log(`    Size: ${r.originalLength} → ${r.sanitizedLength} bytes`);
    }
  }

  if (DRY_RUN && changed > 0) {
    console.log('\nRun with --apply to write these changes to the database.');
    console.log('Review the backup file before applying.\n');
  }

  await mongoose.disconnect();
  console.log('Done.\n');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
