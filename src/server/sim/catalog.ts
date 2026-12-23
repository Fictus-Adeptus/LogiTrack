import type { Hub, Lane, Location, Mode } from "../../shared/contracts"

const hubData = `RTM|Rotterdam|Netherlands|51.95|4.14
SIN|Singapore|Singapore|1.26|103.84
SHA|Shanghai|China|31.23|121.49
LAX|Los Angeles|United States|33.74|-118.26
DXB|Dubai|United Arab Emirates|25.24|55.36
FRA|Frankfurt|Germany|50.04|8.56
HKG|Hong Kong|China|22.31|114.17
PUS|Busan|South Korea|35.08|129.04
NGB|Ningbo|China|29.87|121.55
SZX|Shenzhen|China|22.54|114.06
QIN|Qingdao|China|36.07|120.38
TJN|Tianjin|China|39.13|117.20
KHH|Kaohsiung|Taiwan|22.61|120.28
TYO|Tokyo|Japan|35.63|139.77
OSA|Osaka|Japan|34.65|135.43
SGN|Ho Chi Minh City|Vietnam|10.78|106.72
LCH|Laem Chabang|Thailand|13.09|100.88
PKL|Port Klang|Malaysia|3.02|101.36
JKT|Jakarta|Indonesia|-6.10|106.88
MNL|Manila|Philippines|14.60|120.95
COL|Colombo|Sri Lanka|6.94|79.84
BOM|Mumbai|India|19.09|72.87
MUN|Mundra|India|22.75|69.72
MAA|Chennai|India|13.09|80.29
DAC|Dhaka|Bangladesh|23.84|90.40
KHI|Karachi|Pakistan|24.84|66.98
JED|Jeddah|Saudi Arabia|21.46|39.14
SUZ|Suez|Egypt|29.95|32.55
IST|Istanbul|Türkiye|41.01|28.97
PIR|Piraeus|Greece|37.94|23.63
GIO|Gioia Tauro|Italy|38.45|15.91
VLC|Valencia|Spain|39.43|-0.32
BCN|Barcelona|Spain|41.35|2.16
ALG|Algeciras|Spain|36.13|-5.43
TNG|Tanger Med|Morocco|35.89|-5.50
LEH|Le Havre|France|49.45|0.16
ANR|Antwerp|Belgium|51.26|4.38
HAM|Hamburg|Germany|53.52|9.94
FXT|Felixstowe|United Kingdom|51.96|1.31
LHR|London|United Kingdom|51.47|-0.45
CDG|Paris|France|49.01|2.55
MAD|Madrid|Spain|40.50|-3.57
MIL|Milan|Italy|45.46|9.19
WAW|Warsaw|Poland|52.17|20.97
PRG|Prague|Czechia|50.10|14.26
VIE|Vienna|Austria|48.11|16.57
BUD|Budapest|Hungary|47.43|19.26
GDN|Gdańsk|Poland|54.40|18.68
GOT|Gothenburg|Sweden|57.69|11.86
OSL|Oslo|Norway|59.91|10.75
DUR|Durban|South Africa|-29.87|31.02
CPT|Cape Town|South Africa|-33.90|18.44
MBA|Mombasa|Kenya|-4.06|39.65
LOS|Lagos|Nigeria|6.45|3.37
JFK|New York|United States|40.64|-73.78
SAV|Savannah|United States|32.12|-81.15
HOU|Houston|United States|29.72|-95.26
MIA|Miami|United States|25.80|-80.28
ORD|Chicago|United States|41.98|-87.90
MEM|Memphis|United States|35.04|-89.98
ATL|Atlanta|United States|33.64|-84.43
SEA|Seattle|United States|47.58|-122.34
OAK|Oakland|United States|37.79|-122.32
YVR|Vancouver|Canada|49.29|-123.10
YYZ|Toronto|Canada|43.68|-79.63
MEX|Mexico City|Mexico|19.44|-99.07
ZLO|Manzanillo|Mexico|19.06|-104.30
PTY|Panama City|Panama|8.98|-79.56
CTG|Cartagena|Colombia|10.40|-75.53
LIM|Lima|Peru|-12.02|-77.11
SSZ|Santos|Brazil|-23.96|-46.33
BUE|Buenos Aires|Argentina|-34.59|-58.37
SYD|Sydney|Australia|-33.96|151.22
MEL|Melbourne|Australia|-37.83|144.91
AKL|Auckland|New Zealand|-36.84|174.77`

export const hubCatalog = hubData.split("\n").map((row): Omit<Hub, "congestion" | "dwell" | "weatherImpact" | "throughput"> => {
  const [code, name, country, lat, lon] = row.split("|")
  return { id: code, code, name, country, lat: Number(lat), lon: Number(lon) }
})

export function distanceBetween(a: Location, b: Location) {
  const rad = Math.PI / 180
  const chord = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(chord)))
}

const carriers: Record<Mode, string[]> = {
  Sea: ["Meridian Ocean", "Blue Falcon Lines", "Northern Star Shipping", "Ocean Bridge Freight"],
  Air: ["Skybridge Cargo", "Aurora Air Freight", "Horizon Cargo", "Albatross Air"],
  Road: ["Terra Logistics", "Atlas Trucking", "Transit Freight", "Continental Road Services"],
}

const cargo = [
  { name: "Machine components", customer: "Aster Industries", dollarsPerKg: 22 }, { name: "Clinical supplies", customer: "Norden Medical", dollarsPerKg: 95 },
  { name: "Consumer electronics", customer: "Pacific Assembly", dollarsPerKg: 115 }, { name: "Fresh produce", customer: "Zephyr Foods", dollarsPerKg: 4 },
  { name: "Textile consignment", customer: "Origin Trading", dollarsPerKg: 12 }, { name: "Automotive parts", customer: "Helix Manufacturing", dollarsPerKg: 28 },
  { name: "Industrial equipment", customer: "Morrow Group", dollarsPerKg: 43 }, { name: "Retail inventory", customer: "Fieldwork Retail", dollarsPerKg: 17 },
]

export function shipmentCommercials(mode: Mode, weight: number, index: number) {
  const item = cargo[index % cargo.length]
  const modePremium = { Sea: 0.85, Air: 1.55, Road: 1 }[mode]
  const variation = 0.85 + (index * 37 % 31) / 100
  const options = carriers[mode]
  return {
    name: item.name,
    customer: item.customer,
    carrier: options[(index + Math.floor(index / options.length)) % options.length],
    cargoValue: Math.round(weight * item.dollarsPerKg * modePremium * variation / 100) * 100,
  }
}

const corridors: Record<Mode, string> = {
  Sea: "RTM-SIN SIN-SHA SHA-LAX SHA-RTM SIN-DXB PUS-LAX NGB-LAX SZX-SEA QIN-YVR TJN-PUS KHH-OAK TYO-SEA OSA-PUS SGN-SIN LCH-PKL PKL-COL JKT-SIN MNL-HKG COL-JED BOM-DXB MUN-JED MAA-COL KHI-DXB JED-SUZ SUZ-PIR PIR-GIO GIO-VLC VLC-ALG ALG-TNG TNG-LEH LEH-ANR ANR-HAM HAM-FXT FXT-RTM RTM-JFK RTM-SAV DUR-CPT MBA-DUR LOS-TNG HOU-PTY MIA-CTG ZLO-LAX PTY-LIM CTG-SSZ SSZ-BUE SIN-SYD SYD-MEL MEL-AKL",
  Air: "FRA-LAX DXB-FRA SIN-FRA HKG-LAX SHA-FRA HKG-DXB DAC-DXB BOM-LHR JFK-LHR CDG-JFK ORD-FRA MEM-SEA ATL-DXB YYZ-FRA MEX-MAD LIM-MIA SYD-SIN TYO-LAX JKT-SYD",
  Road: "RTM-ANR ANR-CDG CDG-MAD MAD-VLC VLC-BCN BCN-MIL MIL-FRA FRA-HAM HAM-GDN GDN-WAW WAW-PRG PRG-VIE VIE-BUD GOT-OSL LAX-OAK SEA-YVR",
}
export const laneCatalog = (Object.keys(corridors) as Mode[]).flatMap((mode) =>
  corridors[mode].split(" ").map((route): Omit<Lane, "traffic"> => {
    const [originId, destinationId] = route.split("-")
    const a = hubCatalog.find((hub) => hub.id === originId)!
    const b = hubCatalog.find((hub) => hub.id === destinationId)!
    const distance = Math.round(distanceBetween(a, b) * (mode === "Road" ? 1.21 : mode === "Sea" ? 1.16 : 1.03))
    return { id: `${mode.toLowerCase()}-${route.toLowerCase()}`, originId, destinationId, mode, name: `${a.name} → ${b.name}`, distance }
  }),
)
