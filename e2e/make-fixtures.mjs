import writeExcelFile from 'write-excel-file/node';
import { writeFileSync, mkdirSync } from 'node:fs';
const OUT = `${process.env.E2E_OUT || new URL('./out', import.meta.url).pathname}/fx`;
mkdirSync(OUT, { recursive: true });
const text = (v) => (v === null ? null : { value: v });
const num = (v) => ({ value: v, type: Number });
const header = ['Name', 'Length', 'Width', 'Thickness', 'Qty', 'Material', 'Grain', 'Face', 'Colour', 'North', 'South', 'East', 'West', 'Notes'].map((v) => ({ value: v, fontWeight: 'bold' }));
const good = [
  header,
  [text('Door'), num(716), num(396), num(18), num(4), text('Birch ply 18'), text('along'), text('top'), text('White'), text('PVC white 22x1'), text('yes'), text('no'), null, text('Drill, "hinges"')],
  [text('Back panel'), num(716), num(796), num(12), num(1), text('MDF 12'), null, null, null, null, null, null, null, null],
  [text('باب خزانة'), num(700), num(350), num(18), num(2), text('Birch ply 18'), text('بالطول'), null, null, text('x'), null, null, null, null],
];
writeFileSync(`${OUT}/good.xlsx`, await writeExcelFile(good).toBuffer());
const bad = [header, [text('Door'), num(716), num(396), num(18), num(4), text('Birch ply 18'), null, null, null, null, null, null, null, null], [text('Ghost'), num(100), num(100), num(18), num(1), text('Nonexistent board'), null, null, null, text('PVC white 22x1'), null, null, null, null]];
writeFileSync(`${OUT}/bad.xlsx`, await writeExcelFile(bad).toBuffer());
writeFileSync(`${OUT}/parts.json`, JSON.stringify({ parts: [{ name: 'Json shelf', length: 764, width: 520, thickness: 18, quantity: 3, material: 'PLY-BIRCH18', edgeNorth: 'PVC white 22x1' }, { name: 'Json strip', length: 2000, width: 60, thickness: 18, material: 'Birch ply 18' }] }));
writeFileSync(`${OUT}/parts.csv`, 'name,length,width,thickness,quantity,materialId,edgeNorth\nCsv plinth,1800,100,18,1,PLY-BIRCH18,\nCsv rail,900,80,18,2,PLY-BIRCH18,MAT-ABS-OAK\n');
console.log('fixtures written');
