/**
 * Reference timber species. APPROXIMATE general-table values for estimating only. NOT certified data.
 *
 * Sources checked when this list was made (2026-12-03):
 *  - Density: EngineeringToolbox "Wood Species - Densities" page. It says "seasoned & dry wood" and gives no
 *    moisture content. Where the page gives a range, `density` is the midpoint and the range is kept in
 *    densityMin / densityMax. Where it names the species or origin, that value is used as it is.
 *  - Hardness (Janka, lbf): Wikipedia "Janka hardness test" table. Hardness is left out wherever the table's species
 *    did not clearly match the species used for the density.
 * Always confirm with the supplier before ordering or engineering with these figures.
 */
const DENSITY = 'Density: EngineeringToolbox (seasoned dry wood).';
const JANKA = 'Hardness: Wikipedia Janka table.';

export const TIMBER_REFERENCE = Object.freeze([
  { id: 'REF-oak-english', commonName: 'Oak, English (European)', commonNameAr: 'بلوط', scientificName: 'Quercus robur', type: 'hardwood', density: 740, janka: 1120, origin: 'Europe', notes: `${DENSITY} Value is for English brown oak. ${JANKA}` },
  { id: 'REF-oak-red', commonName: 'Oak, red (American)', commonNameAr: 'بلوط', scientificName: 'Quercus rubra', type: 'hardwood', density: 740, janka: 1290, origin: 'North America', notes: `${DENSITY} ${JANKA}` },
  { id: 'REF-oak-white', commonName: 'Oak, white (American)', commonNameAr: 'بلوط', scientificName: 'Quercus alba', type: 'hardwood', density: 770, janka: 1360, origin: 'North America', notes: `${DENSITY} ${JANKA}` },
  { id: 'REF-beech', commonName: 'Beech (European)', commonNameAr: 'زان', scientificName: 'Fagus sylvatica', type: 'hardwood', density: 800, densityMin: 700, densityMax: 900, origin: 'Europe', notes: `${DENSITY} Midpoint of the 700-900 range for beech.` },
  { id: 'REF-ash-white', commonName: 'Ash, white (American)', scientificName: 'Fraxinus americana', type: 'hardwood', density: 750, densityMin: 650, densityMax: 850, janka: 1320, origin: 'North America', notes: `${DENSITY} Midpoint of the 650-850 range for white ash. ${JANKA}` },
  { id: 'REF-walnut-black', commonName: 'Walnut, American black', commonNameAr: 'جوز', scientificName: 'Juglans nigra', type: 'hardwood', density: 630, janka: 1010, origin: 'North America', notes: `${DENSITY} ${JANKA}` },
  { id: 'REF-maple-hard', commonName: 'Maple, hard (sugar)', commonNameAr: 'قيقب', scientificName: 'Acer saccharum', type: 'hardwood', density: 685, densityMin: 620, densityMax: 750, janka: 1450, origin: 'North America', notes: `${DENSITY} Midpoint of the 620-750 range given for maple in general. ${JANKA}` },
  { id: 'REF-birch-european', commonName: 'Birch, European', commonNameAr: 'بتولا', type: 'hardwood', density: 670, origin: 'Europe', notes: DENSITY },
  { id: 'REF-cherry-european', commonName: 'Cherry, European', commonNameAr: 'كرز', type: 'hardwood', density: 630, origin: 'Europe', notes: DENSITY },
  { id: 'REF-poplar', commonName: 'Poplar', commonNameAr: 'حور', type: 'hardwood', density: 425, densityMin: 350, densityMax: 500, notes: `${DENSITY} Midpoint of the 350-500 range.` },
  { id: 'REF-teak-burma', commonName: 'Teak (Burma)', commonNameAr: 'ساج', scientificName: 'Tectona grandis', type: 'hardwood', density: 740, origin: 'Myanmar', notes: `${DENSITY} Teak density differs by origin (the page lists 660-980). Published Janka figures for teak differ between sources, so none is given.` },
  { id: 'REF-mahogany-honduras', commonName: 'Mahogany, Honduras', commonNameAr: 'ماهوجني', scientificName: 'Swietenia macrophylla', type: 'hardwood', density: 650, janka: 800, origin: 'Central and South America', notes: `${DENSITY} ${JANKA}` },
  { id: 'REF-meranti-dark-red', commonName: 'Meranti, dark red', type: 'hardwood', density: 710, origin: 'South-East Asia', notes: DENSITY },
  { id: 'REF-pine-scots', commonName: 'Pine, Scots', commonNameAr: 'صنوبر', scientificName: 'Pinus sylvestris', type: 'softwood', density: 510, origin: 'Europe', notes: DENSITY },
  { id: 'REF-spruce-norway', commonName: 'Spruce, Norway', commonNameAr: 'تنوب', scientificName: 'Picea abies', type: 'softwood', density: 430, origin: 'Europe', notes: DENSITY },
  { id: 'REF-douglas-fir', commonName: 'Douglas fir', scientificName: 'Pseudotsuga menziesii', type: 'softwood', density: 530, janka: 660, origin: 'North America', notes: `${DENSITY} ${JANKA}` },
  { id: 'REF-cedar-western-red', commonName: 'Cedar, western red', commonNameAr: 'أرز', scientificName: 'Thuja plicata', type: 'softwood', density: 380, janka: 350, origin: 'North America', notes: `${DENSITY} ${JANKA}` },
]);
