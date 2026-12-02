export function normalizeApiList(response) {
    const payload = response?.data?.data ?? response?.data;
    if (Array.isArray(payload)) {
        return payload;
    }
    if (Array.isArray(payload?.items)) {
        return payload.items;
    }
    return [];
}

export function resolveBackendMaterial(materials, pickedMaterial) {
    if (!pickedMaterial) {
        return null;
    }
    if (!Array.isArray(materials) || materials.length === 0) {
        return null;
    }

    const backendMaterialId = String(pickedMaterial.backendMaterialId || '').toLowerCase();
    if (backendMaterialId) {
        const byBackendId = materials.find((row) => String(row.id || '').toLowerCase() === backendMaterialId);
        if (byBackendId) {
            return byBackendId;
        }
    }

    const pickedMaterialId = String(pickedMaterial.materialId || '').toLowerCase();
    if (pickedMaterialId) {
        const byId = materials.find((row) => String(row.id || '').toLowerCase() === pickedMaterialId);
        if (byId) {
            return byId;
        }
    }

    const byCode = materials.find((row) => String(row.code || '').toLowerCase() === String(pickedMaterial.code || '').toLowerCase());
    if (byCode) {
        return byCode;
    }

    const byName = materials.find((row) => String(row.name || '').toLowerCase() === String(pickedMaterial.materialName || pickedMaterial.name || '').toLowerCase());
    return byName || null;
}

// Interne šifre MAT-001… su automatske i ne prikazuju se; prikazuje se samo šifra koju je korisnik ukucao.
export function displayCode(code) {
    const value = String(code || '').trim();
    return /^MAT-\d+$/i.test(value) ? '' : value;
}

/** Tip materijala (Željezo, Aluminijum...) iz materijala sa backenda. */
export function materialType(material) {
    return material?.categoryRef?.name
        || material?.subcategoryRef?.category?.name
        || String(material?.category || '').split('/')[0].trim()
        || 'Ostalo';
}

/** Oblik koji MaterialPicker vraća (isti za sve ekrane). */
export function toPickedMaterial(material) {
    const code = displayCode(material.code);
    return {
        id: material.id,
        materialId: material.id,
        variantId: null,
        backendMaterialId: material.id,
        code: material.code,
        name: material.name,
        materialName: material.name,
        categoryName: materialType(material),
        subcategoryName: '',
        unit: material.baseUnit || 'KG',
        buyPrice: Number(material.buyPrice || 0),
        composition: [],
        displayName: code ? `${material.name} (${code})` : material.name,
    };
}

export function formatPickedMaterial(pickedMaterial) {
    if (!pickedMaterial) {
        return '';
    }
    if (pickedMaterial.displayName) return pickedMaterial.displayName;
    const code = displayCode(pickedMaterial.code);
    return code ? `${pickedMaterial.name} (${code})` : pickedMaterial.name || '';
}

// Naziv za štampu = naziv materijala (podmaterijala više nema).
export function pickedMaterialName(pickedMaterial, backendMaterial) {
    return backendMaterial?.name || pickedMaterial?.name || '';
}
