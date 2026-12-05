// Seeds the app's IndexedDB with reference records (plywood, MDF, edge bands, a project) the way the Settings import would,
// then everything else is done through the pages.
module.exports = async function seed(page) {
  await page.evaluate(async () => {
    const open = () => new Promise((res, rej) => { const r = indexedDB.open('timber-industrial'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const db = await open();
    const put = (store, rec) => new Promise((res, rej) => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(rec); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    const now = new Date().toISOString();
    await put('plywood', { id: 'PLY-BIRCH18', name: 'Birch ply 18', thickness: 18, length: 2440, width: 1220, createdAt: now, updatedAt: now });
    await put('industrialPanels', { id: 'PAN-MDF12', name: 'MDF 12', category: 'mdf', thickness: 12, length: 2800, width: 2070, createdAt: now, updatedAt: now });
    await put('materials', { id: 'MAT-PVC-W', name: 'PVC white 22x1', category: 'edge-banding', unit: 'm', unitPrice: 4, currency: 'EGP', productCode: 'W-22', bandMaterial: 'pvc', color: 'White', bandThickness: 1, createdAt: now, updatedAt: now });
    await put('materials', { id: 'MAT-ABS-OAK', name: 'ABS oak 22x2', category: 'edge-banding', unit: 'm', bandMaterial: 'abs', color: 'Oak', bandThickness: 2, createdAt: now, updatedAt: now });
    await put('projects', { id: 'PRJ-KIT', name: 'Kitchen Ahmed', code: 'KIT', status: 'active', createdAt: now, updatedAt: now });
    await put('projects', { id: 'PRJ-NOCODE', name: 'No code project', status: 'planned', createdAt: now, updatedAt: now });
    db.close();
  });
};

/** Parts, a cut list and lastPartCode for the seeded Kitchen project (KIT): 21 pieces over 5 part lines. */
async function seedParts(page) {
  await page.evaluate(async () => {
    const open = () => new Promise((res, rej) => { const r = indexedDB.open('timber-industrial'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const db = await open();
    const put = (store, rec) => new Promise((res, rej) => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(rec); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    const now = new Date().toISOString();
    const base = { projectId: 'PRJ-KIT', createdAt: now, updatedAt: now };
    await put('cutLists', { id: 'CL-BASE', name: 'Base units', projectId: 'PRJ-KIT', status: 'draft', createdAt: now, updatedAt: now });
    await put('parts', { ...base, id: 'KIT-001', name: 'Side panel', materialId: 'PLY-BIRCH18', length: 720, width: 560, thickness: 18, quantity: 4, grain: 'along', surface: 'top', color: 'Oak', edgeNorth: 'MAT-PVC-W', edgeSouth: 'MAT-PVC-W', cutListId: 'CL-BASE' });
    await put('parts', { ...base, id: 'KIT-002', name: 'Top', materialId: 'PLY-BIRCH18', length: 800, width: 560, thickness: 18, quantity: 1, edgeEast: 'MAT-ABS-OAK', cutListId: 'CL-BASE' });
    await put('parts', { ...base, id: 'KIT-003', name: 'Back', materialId: 'PAN-MDF12', length: 716, width: 796, thickness: 12, quantity: 2, notes: 'Drill 4 holes' });
    await put('parts', { ...base, id: 'KIT-010', name: 'Adjustable shelf with a very long descriptive name for the label', materialId: 'PLY-BIRCH18', length: 764, width: 520, thickness: 18, quantity: 12 });
    await put('parts', { ...base, id: 'KIT-011', name: 'باب خزانة', materialId: 'PLY-BIRCH18', length: 700, width: 350, thickness: 18, quantity: 2, grain: 'across', color: 'بلوط' });
    const tx = db.transaction('projects', 'readwrite');
    const store = tx.objectStore('projects');
    const rec = await new Promise((res) => { const g = store.get('PRJ-KIT'); g.onsuccess = () => res(g.result); });
    store.put({ ...rec, lastPartCode: 'KIT-011' });
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  });
}
module.exports.seedParts = seedParts;
