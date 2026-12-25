/**
 * Developer & project configuration used across the Home, About, Data & Contact pages.
 */
export const SITE_CONFIG = {
  appName: 'Kolkata Go',
  appVersion: '1.10.4',
  /** Used in search results, the sitemap and shared links. Change it when the domain changes. */
  url: 'https://kolkata-go.vercel.app',
  tagline: 'One route across Metro, Rail, Bus, Minibus & Auto',
  developer: {
    name: 'Aminul Islam',
    role: 'Creator & Lead Developer',
    affiliation: 'IIEST Shibpur · Howrah',
    email: 'aminulislam03905@gmail.com',
    github: 'https://github.com/aminulislam33',
    linkedin: 'https://www.linkedin.com/in/aminulee',
    location: 'IIEST Shibpur, Howrah - 711103, West Bengal',
    photo: '/developer.webp',
    bio: 'Built in Kolkata to make everyday commuting simpler, faster, and more transparent — uniting Metro, suburban rail, buses, minibuses, and shared autos with honest time/fare trade-offs, verified live disruption reports, and community-reviewed route updates.',
  },
  /** Shown publicly on the support page. `qrImage` must encode the same UPI ID. */
  support: {
    upiId: 'alfaz1873@oksbi',
    payee: 'Aminul Islam',
    qrImage: '/upi-qr.png',
  },
  zoneProgress: [
    { zone: 'Kolkata Metro (All 5 Lines)', status: 'Complete', pct: 100, note: 'Blue, Green, Orange, Purple & Yellow operational lines with real OSM tracks.' },
    { zone: 'Howrah Zone — South Kolkata', status: 'Complete', pct: 100, note: 'All major buses, AC services & 10 minibuses.' },
    { zone: 'Howrah Zone — South-West Kolkata', status: 'Complete', pct: 100, note: 'Behala, Thakurpukur, Garden Reach, Metiabruz, Maheshtala, Joka & Amtala.' },
    { zone: 'Howrah Zone — East Kolkata', status: 'Complete', pct: 100, note: 'Salt Lake, Sector V, New Town, VIP Rd, Airport & Bantala.' },
    { zone: 'Howrah Zone — North, Central & Local', status: 'Complete', pct: 100, note: 'BT Rd, Barasat, Barrackpore, short-distance Central termini & Howrah suburbs.' },
    { zone: 'Central Kolkata Zone (All 8 Hubs)', status: 'Complete', pct: 100, note: 'Esplanade, Babughat, B.B.D. Bagh, Sealdah, Park Circus, Manictala, Beliaghata & Razabazar.' },
    { zone: 'Other Zones (East, North, South)', status: 'Planned', pct: 10, note: 'Will deduplicate automatically against already-imported routes.' },
  ],
};
