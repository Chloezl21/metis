// Flag state from an MMSI's Maritime Identification Digits (MID), for the
// flags commercial shipping most often flies. Unlisted MIDs show the code.
const RANGES = [
  [[201], 'Albania'], [[205], 'Belgium'], [[209, 210, 212], 'Cyprus'], [[211, 218], 'Germany'],
  [[215, 229, 248, 249, 256], 'Malta'], [[219, 220], 'Denmark'], [[224, 225], 'Spain'],
  [[226, 227, 228], 'France'], [[230], 'Finland'], [[232, 233, 234, 235], 'United Kingdom'],
  [[236], 'Gibraltar'], [[237, 239, 240, 241], 'Greece'], [[244, 245, 246], 'Netherlands'],
  [[247], 'Italy'], [[255], 'Portugal (Madeira)'], [[257, 258, 259], 'Norway'], [[261], 'Poland'],
  [[263], 'Portugal'], [[265, 266], 'Sweden'], [[271], 'Türkiye'], [[272], 'Ukraine'],
  [[273], 'Russia'], [[275], 'Latvia'], [[276], 'Estonia'], [[277], 'Lithuania'],
  [[304, 305], 'Antigua and Barbuda'], [[308, 309, 311], 'Bahamas'], [[310], 'Bermuda'],
  [[312], 'Belize'], [[314], 'Barbados'], [[316], 'Canada'], [[319], 'Cayman Islands'],
  [[338, 366, 367, 368, 369], 'United States'], [[341], 'Saint Kitts and Nevis'], [[345], 'Mexico'],
  [[351, 352, 353, 354, 355, 356, 357, 370, 371, 372, 373, 374], 'Panama'],
  [[375, 376, 377], 'Saint Vincent and the Grenadines'], [[403], 'Saudi Arabia'], [[405], 'Bangladesh'],
  [[412, 413, 414], 'China'], [[416], 'Taiwan'], [[417], 'Sri Lanka'], [[419], 'India'],
  [[422], 'Iran'], [[431, 432], 'Japan'], [[440, 441], 'South Korea'], [[455], 'Maldives'],
  [[461], 'Oman'], [[463], 'Pakistan'], [[466], 'Qatar'], [[470, 471], 'United Arab Emirates'],
  [[477], 'Hong Kong'], [[503], 'Australia'], [[511], 'Palau'], [[512], 'New Zealand'],
  [[518], 'Cook Islands'], [[525], 'Indonesia'], [[533], 'Malaysia'], [[538], 'Marshall Islands'],
  [[548], 'Philippines'], [[563, 564, 565, 566], 'Singapore'], [[567], 'Thailand'],
  [[572], 'Tuvalu'], [[574], 'Vietnam'], [[577], 'Vanuatu'], [[601], 'South Africa'],
  [[613], 'Cameroon'], [[620], 'Comoros'], [[621], 'Djibouti'], [[622], 'Egypt'],
  [[636, 637], 'Liberia'], [[657], 'Nigeria'], [[667], 'Sierra Leone'], [[671], 'Togo'],
  [[677], 'Tanzania'], [[701], 'Argentina'], [[710], 'Brazil'], [[725], 'Chile'],
  [[730], 'Colombia'], [[760], 'Peru'], [[775], 'Venezuela'],
];
const MID = new Map();
for (const [mids, name] of RANGES) for (const m of mids) MID.set(String(m), name);

export function flagOf(mmsi) {
  const s = String(mmsi || '');
  if (s.length !== 9) return null;
  return MID.get(s.slice(0, 3)) || `MID ${s.slice(0, 3)}`;
}
