// Prelazak na "materijal bez podmaterijala" + spajanje duplikata + izvještaj o duplim knjiženjima.
//
//   cd backend
//   node scripts/migrate-materials.mjs            → samo prikaže šta bi uradio (ništa ne mijenja)
//   node scripts/migrate-materials.mjs --apply    → izvrši sve u jednoj transakciji
//   dodatno: --skip-duplicates                    → ne spaja materijale istog naziva
//
// Prije --apply napravi backup baze (pg_dump).
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const SKIP_DUPLICATES = process.argv.includes('--skip-duplicates');

const MATERIAL_TABLES = [
  'contract', 'contractItem', 'contractTransaction', 'announcement', 'weighTicket', 'lot',
  'workOrder', 'salesOrder', 'salesOrderItem', 'inventoryStock', 'inventoryTransaction', 'xrfAnalysis',
];

const num = (v) => Number(v || 0);
const kg = (v) => `${num(v).toLocaleString('de-DE', { maximumFractionDigits: 2 })} kg`;
const normName = (name) => String(name || '')
  .toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/đ/g, 'dj').replace(/[^a-z0-9]+/g, ' ')
  .trim();

async function reportDoubleBookings() {
  // svako zatvaranje vaganja upisuje "Auto IN/OUT from weigh ticket <kod>"; isti kod 2+ puta = dupla knjiženja
  const rows = await prisma.inventoryTransaction.findMany({
    where: { note: { contains: 'from weigh ticket' } },
    select: { note: true, quantityKg: true, createdAt: true, material: { select: { name: true } } },
  });
  const byNote = new Map();
  for (const row of rows) {
    const list = byNote.get(row.note) || [];
    list.push(row);
    byNote.set(row.note, list);
  }
  const doubles = [...byNote.values()].filter((list) => list.length > 1);
  console.log(`\n=== Dupla knjiženja vaganja: ${doubles.length}`);
  for (const list of doubles) {
    console.log(`  ${list[0].note} · ${list[0].material?.name} · ${list.length}× po ${kg(list[0].quantityKg)} · ${list.map((r) => r.createdAt.toISOString().slice(0, 16)).join(', ')}`);
  }
  if (doubles.length) console.log('  → ova stanja treba ručno ispraviti (Skini stanje / Dodaj stanje) za višak.');
}

async function reportNoLocation() {
  const rows = await prisma.inventoryStock.findMany({
    where: { companyId: null, NOT: { stockKg: 0 } },
    include: { material: { select: { name: true } } },
  });
  console.log(`\n=== Stanje bez lokacije: ${rows.length}`);
  for (const row of rows) console.log(`  ${row.material?.name}: ${kg(row.stockKg)} (zona ${row.zone})`);
  if (rows.length) console.log('  → to je roba knjižena bez odabrane lokacije; ne vidi se na Pale/BL/Bijeljina.');
}

async function findDuplicates() {
  const materials = await prisma.material.findMany({
    where: { archived: false },
    select: { id: true, code: true, name: true, createdAt: true, _count: { select: { inventoryTransactions: true, weighTickets: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const groups = new Map();
  for (const m of materials) {
    const key = normName(m.name);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) || []), m]);
  }
  return [...groups.values()].filter((list) => list.length > 1).map((list) => {
    // ostaje onaj sa najviše prometa, pa najstariji
    const sorted = [...list].sort((a, b) => (b._count.inventoryTransactions + b._count.weighTickets) - (a._count.inventoryTransactions + a._count.weighTickets) || a.createdAt - b.createdAt);
    return { keep: sorted[0], drop: sorted.slice(1) };
  });
}

async function mergeDuplicate(tx, keepId, dropId) {
  for (const table of MATERIAL_TABLES) {
    await tx[table].updateMany({ where: { materialId: dropId }, data: { materialId: keepId } });
  }
  await tx.materialVariant.deleteMany({ where: { materialId: dropId } });
  await tx.material.delete({ where: { id: dropId } });
}

// ista narudžba sa dvije stavke istog materijala (nakon spajanja) → jedna stavka
async function mergeContractItems(tx) {
  const items = await tx.contractItem.findMany({ orderBy: { id: 'asc' } });
  const seen = new Map();
  let merged = 0;
  for (const item of items) {
    const key = `${item.contractId}:${item.materialId}`;
    const first = seen.get(key);
    if (!first) { seen.set(key, item); continue; }
    const qty = first.qtyKg === null && item.qtyKg === null ? null : num(first.qtyKg) + num(item.qtyKg);
    first.qtyKg = qty;
    first.doneKg = num(first.doneKg) + num(item.doneKg);
    await tx.contractItem.update({ where: { id: first.id }, data: { qtyKg: qty, doneKg: first.doneKg } });
    await tx.contractItem.delete({ where: { id: item.id } });
    merged += 1;
  }
  return merged;
}

// svi redovi stanja istog materijala/lokacije/zone → jedan red bez podmaterijala
async function mergeStockRows(tx) {
  const rows = await tx.inventoryStock.findMany({ orderBy: { id: 'asc' } });
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.materialId}:${row.companyId || ''}:${row.zone}`;
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  let merged = 0;
  for (const list of groups.values()) {
    const keep = list.find((r) => !r.materialVariantId) || list[0];
    const total = list.reduce((sum, r) => sum + num(r.stockKg), 0);
    const positive = list.filter((r) => num(r.stockKg) > 0);
    const positiveKg = positive.reduce((sum, r) => sum + num(r.stockKg), 0);
    const avg = positiveKg > 0 ? positive.reduce((sum, r) => sum + num(r.stockKg) * num(r.avgBuyPrice), 0) / positiveKg : num(keep.avgBuyPrice);
    for (const row of list) {
      if (row.id === keep.id) continue;
      await tx.inventoryTransaction.updateMany({ where: { stockId: row.id }, data: { stockId: keep.id } });
      await tx.inventoryStock.delete({ where: { id: row.id } });
      merged += 1;
    }
    await tx.inventoryStock.update({ where: { id: keep.id }, data: { materialVariantId: null, stockKg: total, avgBuyPrice: avg } });
  }
  return merged;
}

async function main() {
  console.log(APPLY ? '*** IZVRŠAVAM (--apply) ***' : '*** PROBA: ništa se ne mijenja. Za izvršenje dodaj --apply ***');

  await reportDoubleBookings();
  await reportNoLocation();

  const duplicates = SKIP_DUPLICATES ? [] : await findDuplicates();
  console.log(`\n=== Duplikati materijala (isti naziv): ${duplicates.length}`);
  for (const { keep, drop } of duplicates) {
    console.log(`  ostaje: ${keep.name} [${keep.code}] · spaja se: ${drop.map((d) => `${d.name} [${d.code}]`).join(', ')}`);
  }

  const variantCount = await prisma.materialVariant.count();
  const stockRows = await prisma.inventoryStock.count();
  console.log(`\n=== Podmaterijala za brisanje: ${variantCount} · redova stanja prije spajanja: ${stockRows}`);

  if (!APPLY) {
    console.log('\nNišta nije promijenjeno. Pokreni ponovo sa --apply kad provjeriš spisak iznad.');
    return;
  }

  const before = await prisma.inventoryStock.aggregate({ _sum: { stockKg: true } });
  await prisma.$transaction(async (tx) => {
    for (const { keep, drop } of duplicates) {
      for (const d of drop) await mergeDuplicate(tx, keep.id, d.id);
    }
    const items = await mergeContractItems(tx);
    const merged = await mergeStockRows(tx);
    await tx.inventoryTransaction.updateMany({ where: { NOT: { materialVariantId: null } }, data: { materialVariantId: null } });
    await tx.materialVariant.deleteMany({});
    const after = await tx.inventoryStock.aggregate({ _sum: { stockKg: true } });
    // ukupna količina na skladištu se ne smije promijeniti spajanjem
    if (Math.abs(num(before._sum.stockKg) - num(after._sum.stockKg)) > 0.01) {
      throw new Error(`Ukupno stanje se promijenilo (${kg(before._sum.stockKg)} → ${kg(after._sum.stockKg)}), poništavam.`);
    }
    console.log(`\nSpojeno stavki narudžbi: ${items} · spojeno redova stanja: ${merged} · ukupno stanje ostalo ${kg(after._sum.stockKg)}`);
  }, { timeout: 300000, maxWait: 30000 });
  console.log('Gotovo.');
}

main()
  .catch((error) => {
    console.error('GREŠKA:', error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
