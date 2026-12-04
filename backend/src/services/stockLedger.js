import { randomUUID } from 'node:crypto';

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Stanje se vodi po materijalu + lokaciji + zoni (bez podmaterijala). Stari redovi po podmaterijalima
// se i dalje sabiraju dok ih migracija ne spoji. FOR UPDATE: dva vaganja istog materijala u isto vrijeme
// čekaju jedno na drugo umjesto da prepišu stanje.
async function lockStockRows(tx, materialId, companyId, zone) {
  if (tx.$queryRaw) {
    await tx.$queryRaw`SELECT "id" FROM "InventoryStock" WHERE "materialId" = ${materialId} AND "companyId" IS NOT DISTINCT FROM ${companyId} AND "zone" = ${zone} FOR UPDATE`;
  }
  return tx.inventoryStock.findMany({ where: { materialId, companyId, zone }, orderBy: { id: 'asc' } });
}

async function mainStockRow(tx, rows, materialId, companyId, zone) {
  const existing = rows.find((row) => !row.materialVariantId) || rows[0];
  if (existing) return existing;
  return tx.inventoryStock.create({
    data: { materialId, materialVariantId: null, zone, stockKg: 0, avgBuyPrice: 0, companyId },
  });
}

export async function createMovement(tx, {
  prefix,
  materialId,
  stockId,
  type,
  quantityKg,
  unitPrice = null,
  total = null,
  note = null,
  operationId = null,
  createdBy = null,
  companyId = null,
}) {
  // count()+1 je davao isti kod kad dva računara knjiže u isto vrijeme → cijelo knjiženje padne
  const code = `${prefix}-${Date.now().toString(36).toUpperCase()}${randomUUID().slice(0, 4).toUpperCase()}`;
  return tx.inventoryTransaction.create({
    data: {
      code,
      materialId,
      materialVariantId: null,
      stockId,
      type,
      quantityKg: toNumber(quantityKg, 0),
      unitPrice: unitPrice === null ? null : toNumber(unitPrice, 0),
      total: total === null ? null : toNumber(total, 0),
      note,
      operationId,
      createdBy,
      companyId,
    },
  });
}

export async function applyInbound(tx, {
  materialId,
  quantityKg,
  unitPrice = 0,
  note = null,
  operationId = null,
  createdBy = null,
  companyId = null,
  movementType = 'purchase',
  movementPrefix = 'INV-IN',
  zone = 'DEFAULT',
}) {
  const qty = toNumber(quantityKg, 0);
  if (qty <= 0) throw new Error('Invalid inbound quantity');
  const rows = await lockStockRows(tx, materialId, companyId, zone);
  const stock = await mainStockRow(tx, rows, materialId, companyId, zone);
  const previousStock = toNumber(stock.stockKg, 0);
  const previousAvg = toNumber(stock.avgBuyPrice, 0);
  const price = toNumber(unitPrice, 0);
  const nextStock = previousStock + qty;
  const nextAvg = nextStock > 0 && previousStock >= 0
    ? (((previousStock * previousAvg) + (qty * price)) / nextStock)
    : price || previousAvg;

  await tx.inventoryStock.update({
    where: { id: stock.id },
    data: { stockKg: nextStock, avgBuyPrice: nextAvg },
  });

  await createMovement(tx, {
    prefix: movementPrefix,
    materialId,
    stockId: stock.id,
    type: movementType,
    quantityKg: qty,
    unitPrice: price || null,
    total: price ? qty * price : null,
    note,
    operationId,
    createdBy,
    companyId,
  });

  const totalStock = rows.reduce((sum, row) => sum + toNumber(row.stockKg, 0), 0) + qty;
  return { stockId: stock.id, nextStock: totalStock, avgBuyPrice: nextAvg };
}

export async function applyOutbound(tx, {
  materialId,
  quantityKg,
  unitPrice = 0,
  note = null,
  operationId = null,
  createdBy = null,
  companyId = null,
  movementType = 'sale',
  movementPrefix = 'INV-OUT',
  zone = 'DEFAULT',
}) {
  const qty = toNumber(quantityKg, 0);
  if (qty <= 0) throw new Error('Invalid outbound quantity');
  const rows = await lockStockRows(tx, materialId, companyId, zone);
  const stock = await mainStockRow(tx, rows, materialId, companyId, zone);
  const ordered = [stock, ...rows.filter((row) => row.id !== stock.id)];
  const totalStock = ordered.reduce((sum, row) => sum + toNumber(row.stockKg, 0), 0);
  if (qty > totalStock + 0.0001) {
    throw Object.assign(new Error('Insufficient stock'), { availableKg: totalStock, requestedKg: qty });
  }

  let remaining = qty;
  for (const row of ordered) {
    if (remaining <= 0) break;
    const available = toNumber(row.stockKg, 0);
    const take = Math.min(available, remaining);
    if (take <= 0) continue;
    await tx.inventoryStock.update({
      where: { id: row.id },
      data: { stockKg: available - take },
    });
    remaining -= take;
  }

  const price = toNumber(unitPrice, 0);
  await createMovement(tx, {
    prefix: movementPrefix,
    materialId,
    stockId: stock.id,
    type: movementType,
    quantityKg: qty,
    unitPrice: price || null,
    total: price ? qty * price : null,
    note,
    operationId,
    createdBy,
    companyId,
  });

  return { stockId: stock.id, nextStock: Math.max(0, totalStock - qty) };
}

export async function applyConversion(tx, {
  inputMaterialId,
  outputMaterialId,
  inputQtyKg,
  outputQtyKg,
  companyId = null,
  createdBy = null,
  note = null,
  operationId = null,
  zone = 'DEFAULT',
}) {
  const conversionNote = note || `Conversion ${inputQtyKg}kg -> ${outputQtyKg}kg`;
  await applyOutbound(tx, {
    materialId: inputMaterialId,
    quantityKg: inputQtyKg,
    unitPrice: 0,
    note: `${conversionNote} (consume input)`,
    operationId,
    createdBy,
    companyId,
    movementType: 'production_issue',
    movementPrefix: 'INV-ISSUE',
    zone,
  });
  await applyInbound(tx, {
    materialId: outputMaterialId,
    quantityKg: outputQtyKg,
    unitPrice: 0,
    note: `${conversionNote} (produce output)`,
    operationId,
    createdBy,
    companyId,
    movementType: 'production_receipt',
    movementPrefix: 'INV-RECEIPT',
    zone,
  });
}

export async function applySortingSplit(tx, {
  inputMaterialId,
  inputQtyKg,
  outputs = [],
  companyId = null,
  createdBy = null,
  note = null,
  operationId = null,
  zone = 'DEFAULT',
}) {
  const inputQty = toNumber(inputQtyKg, 0);
  if (inputQty <= 0) {
    throw new Error('Invalid sorting input quantity');
  }
  if (!Array.isArray(outputs) || outputs.length === 0) {
    throw new Error('Sorting outputs are required');
  }

  const normalizedOutputs = outputs.map((item) => ({
    materialId: String(item?.materialId || '').trim(),
    quantityKg: toNumber(item?.quantityKg, 0),
  }));

  if (normalizedOutputs.some((item) => !item.materialId || item.quantityKg <= 0)) {
    throw new Error('Each sorting output must include materialId and positive quantity');
  }

  const outputsTotal = normalizedOutputs.reduce((sum, item) => sum + item.quantityKg, 0);
  if (Math.abs(outputsTotal - inputQty) > 0.01) {
    throw new Error('Sorting outputs total must match input quantity');
  }

  const sortingNote = note || `Sorting ${inputQty}kg into ${normalizedOutputs.length} outputs`;

  await applyOutbound(tx, {
    materialId: inputMaterialId,
    quantityKg: inputQty,
    unitPrice: 0,
    note: `${sortingNote} (consume input)`,
    operationId,
    createdBy,
    companyId,
    movementType: 'production_issue',
    movementPrefix: 'INV-SORT-OUT',
    zone,
  });

  for (const output of normalizedOutputs) {
    await applyInbound(tx, {
      materialId: output.materialId,
      quantityKg: output.quantityKg,
      unitPrice: 0,
      note: `${sortingNote} (output)`,
      operationId,
      createdBy,
      companyId,
      movementType: 'production_receipt',
      movementPrefix: 'INV-SORT-IN',
      zone,
    });
  }
}
