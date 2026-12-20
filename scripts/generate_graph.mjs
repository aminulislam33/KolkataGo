import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates a geographically grounded, directed multi-graph of Kolkata's
 * public transit network (Metro Blue/Green/Orange/Purple/Yellow, Suburban Rail,
 * Major Bus/AC-Bus lines, Auto-Rickshaw stands, and Walking transfer links).
 */

const R_EARTH_KM = 6371.0088;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function round(n, digits = 2) {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

// ============================================================================
// 1. NODES (V) — Real Kolkata Transit Hubs across all modes
// ============================================================================

const nodes = [];
const nodeMap = new Map();

function addNode(id, name, lat, lng, type, zone, options = {}) {
  if (nodeMap.has(id)) {
    throw new Error(`Duplicate node id: ${id}`);
  }
  const node = {
    id,
    name,
    lat: round(lat, 6),
    lng: round(lng, 6),
    type, // metro | rail | bus_stop | auto_stand | hub
    zone,
    aliases: options.aliases || [],
    acAvailable: options.acAvailable ?? type === 'metro',
    stepFree: options.stepFree ?? type === 'metro',
    covered: options.covered ?? (type === 'metro' || type === 'rail'),
  };
  nodes.push(node);
  nodeMap.set(id, node);
  return node;
}

// --- Metro Blue Line (Line 1: North–South) ---
addNode('m_blue_dakshineswar', 'Dakshineswar Metro', 22.6524, 88.3596, 'metro', 'North', { aliases: ['Dakshineswar', 'Temple'] });
addNode('m_blue_baranagar', 'Baranagar Metro', 22.6426, 88.3746, 'metro', 'North', { aliases: ['Baranagar'] });
addNode('m_blue_noapara', 'Noapara Metro', 22.6396, 88.3937, 'metro', 'North', { aliases: ['Noapara'] });
addNode('m_blue_dumdum', 'Dum Dum Metro', 22.6213, 88.3929, 'metro', 'North', { aliases: ['Dum Dum'] });
addNode('m_blue_belgachia', 'Belgachia Metro', 22.6061, 88.3858, 'metro', 'North', { aliases: ['Belgachia'] });
addNode('m_blue_shyambazar', 'Shyambazar Metro', 22.6011, 88.3728, 'metro', 'North', { aliases: ['Shyambazar', 'Five Point'] });
addNode('m_blue_shobhabazar', 'Shobhabazar Sutanuti Metro', 22.5961, 88.3653, 'metro', 'North', { aliases: ['Shobhabazar', 'Sutanuti'] });
addNode('m_blue_girishpark', 'Girish Park Metro', 22.5872, 88.3627, 'metro', 'North', { aliases: ['Girish Park'] });
addNode('m_blue_mgroad', 'Mahatma Gandhi Road Metro', 22.5801, 88.3611, 'metro', 'Central', { aliases: ['MG Road', 'Burrabazar'] });
addNode('m_blue_central', 'Central Metro', 22.5729, 88.3591, 'metro', 'Central', { aliases: ['Central', 'Bowbazar'] });
addNode('m_blue_chandni', 'Chandni Chowk Metro', 22.5673, 88.3552, 'metro', 'Central', { aliases: ['Chandni', 'Chandni Chowk'] });
addNode('m_blue_esplanade', 'Esplanade Metro', 22.5653, 88.3518, 'metro', 'Central', { aliases: ['Esplanade', 'Dharmatala', 'New Market'] });
addNode('m_blue_parkstreet', 'Park Street Metro', 22.5553, 88.3502, 'metro', 'Central', { aliases: ['Park Street'] });
addNode('m_blue_maidan', 'Maidan Metro', 22.5491, 88.3490, 'metro', 'Central', { aliases: ['Maidan', 'Victoria Memorial'] });
addNode('m_blue_rabindrasadan', 'Rabindra Sadan Metro', 22.5416, 88.3472, 'metro', 'Central', { aliases: ['Rabindra Sadan', 'Exide', 'Nandan'] });
addNode('m_blue_netajibhavan', 'Netaji Bhavan Metro', 22.5338, 88.3461, 'metro', 'South', { aliases: ['Netaji Bhavan', 'Bhawanipur'] });
addNode('m_blue_jatindas', 'Jatin Das Park Metro', 22.5245, 88.3465, 'metro', 'South', { aliases: ['Hazra', 'Jatin Das Park'] });
addNode('m_blue_kalighat', 'Kalighat Metro', 22.5177, 88.3465, 'metro', 'South', { aliases: ['Kalighat', 'Rashbehari'] });
addNode('m_blue_rabindrasarobar', 'Rabindra Sarobar Metro', 22.5076, 88.3457, 'metro', 'South', { aliases: ['Rabindra Sarobar', 'Lake'] });
addNode('m_blue_tollygunge', 'Mahanayak Uttam Kumar Metro', 22.4946, 88.3452, 'metro', 'South', { aliases: ['Tollygunge', 'Tollygunge Metro'] });
addNode('m_blue_netaji', 'Netaji Metro', 22.4819, 88.3476, 'metro', 'South', { aliases: ['Kudghat'] });
addNode('m_blue_suryasen', 'Masterda Surya Sen Metro', 22.4735, 88.3555, 'metro', 'South', { aliases: ['Bansdroni'] });
addNode('m_blue_gitanjali', 'Gitanjali Metro', 22.4694, 88.3663, 'metro', 'South', { aliases: ['Naktala'] });
addNode('m_blue_kavinazrul', 'Kavi Nazrul Metro', 22.4660, 88.3746, 'metro', 'South', { aliases: ['Garia Bazar'] });
addNode('m_blue_shahidkhudiram', 'Shahid Khudiram Metro', 22.4648, 88.3852, 'metro', 'South', { aliases: ['Briji', 'Dhalai Bridge'] });
addNode('m_blue_kavisubhash', 'Kavi Subhash Metro', 22.4728, 88.3977, 'metro', 'South', { aliases: ['New Garia', 'Kavi Subhash'] });

// --- Metro Green Line (Line 2: East–West) ---
addNode('m_green_howrahmaidan', 'Howrah Maidan Metro', 22.5835, 88.3324, 'metro', 'Howrah', { aliases: ['Howrah Maidan'] });
addNode('m_green_howrah', 'Howrah Metro', 22.5844, 88.3426, 'metro', 'Howrah', { aliases: ['Howrah Station Metro'] });
addNode('m_green_mahakaran', 'Mahakaran Metro', 22.5720, 88.3484, 'metro', 'Central', { aliases: ['Mahakaran', 'BBD Bagh', 'Dalhousie', 'Writers Building'] });
addNode('m_green_sealdah', 'Sealdah Metro', 22.5673, 88.3712, 'metro', 'Central', { aliases: ['Sealdah Station Metro'] });
addNode('m_green_phoolbagan', 'Phoolbagan Metro', 22.5723, 88.3910, 'metro', 'East', { aliases: ['Phoolbagan', 'Kankurgachi'] });
addNode('m_green_stadium', 'Salt Lake Stadium Metro', 22.5718, 88.4041, 'metro', 'East', { aliases: ['Yuba Bharati', 'Salt Lake Stadium'] });
addNode('m_green_bengalchemical', 'Bengal Chemical Metro', 22.5797, 88.4063, 'metro', 'East', { aliases: ['Bengal Chemical'] });
addNode('m_green_citycentre', 'City Centre Metro', 22.5867, 88.4083, 'metro', 'East', { aliases: ['City Centre 1', 'CC1'] });
addNode('m_green_centralpark', 'Central Park Metro', 22.5866, 88.4167, 'metro', 'East', { aliases: ['Central Park', 'Salt Lake'] });
addNode('m_green_karunamoyee', 'Karunamoyee Metro', 22.5858, 88.4237, 'metro', 'East', { aliases: ['Karunamoyee'] });
addNode('m_green_sectorv', 'Salt Lake Sector V Metro', 22.5792, 88.4319, 'metro', 'East', { aliases: ['Sector V', 'Sector 5', 'IT Hub', 'Salt Lake Sector V'] });

// --- Metro Orange Line (Line 6: EM Bypass) ---
addNode('m_orange_satyajitray', 'Satyajit Ray Metro', 22.4875, 88.3987, 'metro', 'South', { aliases: ['Hiland Park'] });
addNode('m_orange_jyotirindra', 'Jyotirindra Nandi Metro', 22.4994, 88.4005, 'metro', 'South', { aliases: ['Metro Cash and Carry'] });
addNode('m_orange_kavisukanta', 'Kavi Sukanta Metro', 22.5078, 88.4008, 'metro', 'South', { aliases: ['Kalikapur'] });
addNode('m_orange_ruby', 'Hemanta Mukhopadhyay (Ruby) Metro', 22.5137, 88.4018, 'metro', 'South', { aliases: ['Ruby', 'Ruby More', 'Hemanta Mukhopadhyay'] });
addNode('m_orange_vipbazar', 'VIP Bazar Metro', 22.5219, 88.4019, 'metro', 'East', { aliases: ['VIP Bazar', 'Tagore Park'] });
addNode('m_orange_ritwik', 'Ritwik Ghatak Metro', 22.5315, 88.4014, 'metro', 'East', { aliases: ['Science City South'] });
addNode('m_orange_barunsengupta', 'Barun Sengupta Metro', 22.5396, 88.4012, 'metro', 'East', { aliases: ['Science City'] });
addNode('m_orange_beleghata', 'Beleghata Metro', 22.5599, 88.4063, 'metro', 'East', { aliases: ['Beleghata', 'Metropolitan'] });

// --- Metro Purple Line (Line 3: Southwest) ---
addNode('m_purple_joka', 'Joka Metro', 22.4547, 88.3016, 'metro', 'Southwest', { aliases: ['Joka', 'IIM Calcutta'] });
addNode('m_purple_thakurpukur', 'Thakurpukur Metro', 22.4678, 88.3069, 'metro', 'Southwest', { aliases: ['Thakurpukur'] });
addNode('m_purple_sakherbazar', 'Sakher Bazar Metro', 22.4820, 88.3112, 'metro', 'Southwest', { aliases: ['Sakher Bazar'] });
addNode('m_purple_behalachowrasta', 'Behala Chowrasta Metro', 22.4907, 88.3137, 'metro', 'Southwest', { aliases: ['Behala Chowrasta', 'Behala'] });
addNode('m_purple_behalabazar', 'Behala Bazar Metro', 22.4998, 88.3177, 'metro', 'Southwest', { aliases: ['Behala Bazar'] });
addNode('m_purple_taratala', 'Taratala Metro', 22.5078, 88.3227, 'metro', 'Southwest', { aliases: ['Taratala'] });
addNode('m_purple_majerhat', 'Majerhat Metro', 22.5150, 88.3267, 'metro', 'Southwest', { aliases: ['Majerhat'] });

// --- Metro Yellow Line (Line 4: Airport link) ---
addNode('m_yellow_dumdumcantt', 'Dum Dum Cantt Metro', 22.6331, 88.4149, 'metro', 'Airport', { aliases: ['Dum Dum Cantonment'] });
addNode('m_yellow_jessoreroad', 'Jessore Road Metro', 22.6426, 88.4310, 'metro', 'Airport', { aliases: ['Jessore Road'] });
addNode('m_yellow_airport', 'Jai Hind (Airport) Metro', 22.6524, 88.4426, 'metro', 'Airport', { aliases: ['Kolkata Airport', 'NSCBI', 'Airport', 'CCU', 'Jai Hind'] });

// --- Suburban Railway Stations ---
addNode('r_howrah', 'Howrah Junction', 22.5839, 88.3426, 'rail', 'Howrah', { aliases: ['Howrah Station', 'HWH', 'Howrah'] });
addNode('r_bally', 'Bally Station', 22.6501, 88.3413, 'rail', 'Howrah', { aliases: ['Bally'] });
addNode('r_santragachi', 'Santragachi Junction', 22.5830, 88.2827, 'rail', 'Howrah', { aliases: ['Santragachi'] });
addNode('r_sealdah', 'Sealdah Railway Station', 22.5675, 88.3714, 'rail', 'Central', { aliases: ['Sealdah', 'SDAH'] });
addNode('r_bidhannagar', 'Bidhannagar Road Station', 22.5924, 88.3879, 'rail', 'North', { aliases: ['Ultadanga Rail', 'Bidhannagar'] });
addNode('r_dumdum', 'Dum Dum Junction', 22.6215, 88.3932, 'rail', 'North', { aliases: ['Dum Dum Rail'] });
addNode('r_belgharia', 'Belgharia Station', 22.6570, 88.3849, 'rail', 'North', { aliases: ['Belgharia'] });
addNode('r_parkcircus', 'Park Circus Station', 22.5435, 88.3765, 'rail', 'Central', { aliases: ['Park Circus Rail'] });
addNode('r_ballygunge', 'Ballygunge Junction', 22.5210, 88.3688, 'rail', 'South', { aliases: ['Ballygunge', 'BLN'] });
addNode('r_dhakuria', 'Dhakuria Station', 22.5074, 88.3665, 'rail', 'South', { aliases: ['Dhakuria'] });
addNode('r_jadavpur', 'Jadavpur Station', 22.4959, 88.3709, 'rail', 'South', { aliases: ['Jadavpur Rail', 'Jadavpur University'] });
addNode('r_baghajatin', 'Baghajatin Station', 22.4820, 88.3806, 'rail', 'South', { aliases: ['Baghajatin'] });
addNode('r_garia', 'Garia Railway Station', 22.4673, 88.3910, 'rail', 'South', { aliases: ['Garia Rail'] });
addNode('r_sonarpur', 'Sonarpur Junction', 22.4426, 88.4143, 'rail', 'South', { aliases: ['Sonarpur'] });
addNode('r_lakegardens', 'Lake Gardens Station', 22.5051, 88.3536, 'rail', 'South', { aliases: ['Lake Gardens'] });
addNode('r_tollygunge', 'Tollygunge Rail Station', 22.5075, 88.3441, 'rail', 'South', { aliases: ['Tollygunge Circular'] });
addNode('r_majerhat', 'Majerhat Rail Station', 22.5152, 88.3264, 'rail', 'Southwest', { aliases: ['Majerhat Rail'] });
addNode('r_bracebridge', 'Brace Bridge Station', 22.5162, 88.3137, 'rail', 'Southwest', { aliases: ['Brace Bridge'] });

// --- Major Bus Stops ---
addNode('b_airport', 'NSCBI Airport Bus Stand', 22.6512, 88.4465, 'bus_stop', 'Airport', { aliases: ['Airport Gate', 'CCU Bus'], acAvailable: true, covered: true });
addNode('b_kaikhali', 'Kaikhali / Haldiram Bus Stop', 22.6285, 88.4316, 'bus_stop', 'Airport', { aliases: ['Haldiram', 'Kaikhali', 'VIP Road'], acAvailable: true });
addNode('b_chinar', 'Chinar Park Crossing', 22.6156, 88.4494, 'bus_stop', 'Newtown', { aliases: ['Chinar Park'], acAvailable: true });
addNode('b_ecopark', 'Eco Park Gate 2', 22.6020, 88.4648, 'bus_stop', 'Newtown', { aliases: ['Eco Park'], acAvailable: true });
addNode('b_biswabangla', 'Biswa Bangla Gate', 22.5821, 88.4727, 'bus_stop', 'Newtown', { aliases: ['Biswa Bangla', 'Newtown', 'Action Area 1'], acAvailable: true, covered: true });
addNode('b_dlf', 'DLF Galleria / Candor', 22.5798, 88.4583, 'bus_stop', 'Newtown', { aliases: ['DLF', 'Newtown Bus'], acAvailable: true });
addNode('b_technopolis', 'Technopolis / College More', 22.5764, 88.4342, 'bus_stop', 'East', { aliases: ['College More', 'Technopolis', 'Sector V Bus'], acAvailable: true, covered: true });
addNode('b_karunamoyee', 'Karunamoyee Bus Terminus', 22.5855, 88.4244, 'bus_stop', 'East', { aliases: ['Karunamoyee Bus'], acAvailable: true, covered: true });
addNode('b_chingrighata', 'Chingrighata Crossing', 22.5594, 88.4094, 'bus_stop', 'East', { aliases: ['Chingrighata', 'Nicco Park'], acAvailable: true });
addNode('b_sciencecity', 'Science City Bus Stop', 22.5393, 88.3999, 'bus_stop', 'East', { aliases: ['Science City', 'ITC Sonar'], acAvailable: true });
addNode('b_ruby', 'Ruby Hospital More', 22.5133, 88.4027, 'bus_stop', 'South', { aliases: ['Ruby', 'EM Bypass Ruby'], acAvailable: true });
addNode('b_acropolis', 'Acropolis Mall / Kasba', 22.5146, 88.3879, 'bus_stop', 'South', { aliases: ['Acropolis', 'Kasba', 'Rajdanga'], acAvailable: true });
addNode('b_ultadanga', 'Ultadanga (Hudco) Crossing', 22.5931, 88.3905, 'bus_stop', 'North', { aliases: ['Ultadanga', 'Hudco', 'Bidhannagar Bus'], acAvailable: true });
addNode('b_kankurgachi', 'Kankurgachi Crossing', 22.5784, 88.3910, 'bus_stop', 'East', { aliases: ['Kankurgachi', 'CIT Road'], acAvailable: true });
addNode('b_maniktala', 'Maniktala Crossing', 22.5861, 88.3746, 'bus_stop', 'North', { aliases: ['Maniktala'], acAvailable: true });
addNode('b_shyambazar', 'Shyambazar 5-Point Crossing', 22.6015, 88.3736, 'bus_stop', 'North', { aliases: ['Shyambazar Bus'], acAvailable: true });
addNode('b_dunlop', 'Dunlop More Bus Stop', 22.6524, 88.3775, 'bus_stop', 'North', { aliases: ['Dunlop'], acAvailable: true });
addNode('b_sealdah', 'Sealdah Bus Stand', 22.5678, 88.3702, 'bus_stop', 'Central', { aliases: ['Sealdah Bus'], acAvailable: true });
addNode('b_moulali', 'Moulali Crossing', 22.5608, 88.3663, 'bus_stop', 'Central', { aliases: ['Moulali', 'Entally'], acAvailable: true });
addNode('b_esplanade', 'Esplanade Bus Terminus', 22.5646, 88.3502, 'bus_stop', 'Central', { aliases: ['Esplanade Bus', 'Dharmatala Bus'], acAvailable: true, covered: true });
addNode('b_babughat', 'Babughat Bus Terminus', 22.5698, 88.3401, 'bus_stop', 'Central', { aliases: ['Babughat', 'Eden Gardens'], acAvailable: true });
addNode('b_dalhousie', 'BBD Bagh / Dalhousie Bus Stop', 22.5715, 88.3490, 'bus_stop', 'Central', { aliases: ['Dalhousie', 'BBD Bagh Bus'], acAvailable: true });
addNode('b_howrah', 'Howrah Bus Terminus', 22.5852, 88.3435, 'bus_stop', 'Howrah', { aliases: ['Howrah Bus'], acAvailable: true, covered: true });
addNode('b_nabanna', 'Nabanna Bus Stop', 22.5640, 88.3168, 'bus_stop', 'Howrah', { aliases: ['Nabanna', 'Secretariat'], acAvailable: true });
addNode('b_parkcircus', 'Park Circus 7-Point', 22.5432, 88.3660, 'bus_stop', 'Central', { aliases: ['Park Circus', '7 Point', 'Quest Mall'], acAvailable: true });
addNode('b_parkstreet', 'Park Street Crossing', 22.5549, 88.3511, 'bus_stop', 'Central', { aliases: ['Park Street Bus'], acAvailable: true });
addNode('b_exide', 'Exide More (Rabindra Sadan)', 22.5413, 88.3484, 'bus_stop', 'Central', { aliases: ['Exide', 'AJC Bose'], acAvailable: true });
addNode('b_hazra', 'Hazra Crossing', 22.5236, 88.3474, 'bus_stop', 'South', { aliases: ['Hazra Bus'], acAvailable: true });
addNode('b_rashbehari', 'Rashbehari Crossing', 22.5174, 88.3472, 'bus_stop', 'South', { aliases: ['Rashbehari Bus'], acAvailable: true });
addNode('b_gariahat', 'Gariahat Crossing', 22.5194, 88.3652, 'bus_stop', 'South', { aliases: ['Gariahat', 'Gariahat Market'], acAvailable: true });
addNode('b_golpark', 'Golpark Crossing', 22.5094, 88.3638, 'bus_stop', 'South', { aliases: ['Golpark', 'Southern Avenue'], acAvailable: true });
addNode('b_jadavpur8b', 'Jadavpur 8B Bus Stand', 22.4952, 88.3712, 'bus_stop', 'South', { aliases: ['Jadavpur 8B', '8B', 'Jadavpur Bus'], acAvailable: true, covered: true });
addNode('b_garia5', 'Garia 5 No. Bus Stand', 22.4642, 88.3892, 'bus_stop', 'South', { aliases: ['Garia Bus', 'Garia 5'], acAvailable: true });
addNode('b_tollygunge', 'Tollygunge Phari / Tram Depot', 22.4955, 88.3463, 'bus_stop', 'South', { aliases: ['Tollygunge Bus'], acAvailable: true });
addNode('b_alipore', 'Alipore Zoo / National Library', 22.5364, 88.3324, 'bus_stop', 'South', { aliases: ['Alipore', 'Zoo', 'National Library'], acAvailable: true });
addNode('b_taratala', 'Taratala Crossing', 22.5072, 88.3237, 'bus_stop', 'Southwest', { aliases: ['Taratala Bus'], acAvailable: true });
addNode('b_behala14', 'Behala 14 No. Bus Stand', 22.4986, 88.3168, 'bus_stop', 'Southwest', { aliases: ['Behala', 'Behala 14'], acAvailable: true });
addNode('b_laketown', 'Lake Town / Bangur Crossing', 22.6079, 88.4046, 'bus_stop', 'North', { aliases: ['Lake Town', 'Bangur'], acAvailable: true });
addNode('b_nagerbazar', 'Nagerbazar Crossing', 22.6186, 88.4143, 'bus_stop', 'North', { aliases: ['Nagerbazar'], acAvailable: true });
addNode('b_dumdum', 'Dum Dum Station Bus Stand', 22.6219, 88.3939, 'bus_stop', 'North', { aliases: ['Dum Dum Bus'], acAvailable: true });
addNode('b_kamalgazi', 'Kamalgazi Crossing', 22.4521, 88.3974, 'bus_stop', 'South', { aliases: ['Kamalgazi'], acAvailable: true });

// --- Auto-Rickshaw Stands (Last-mile & high-frequency cross-corridors) ---
addNode('a_gariahat', 'Gariahat Auto Stand', 22.5191, 88.3658, 'auto_stand', 'South', { aliases: ['Gariahat Auto'] });
addNode('a_rashbehari', 'Rashbehari Auto Stand', 22.5179, 88.3474, 'auto_stand', 'South', { aliases: ['Rashbehari Auto'] });
addNode('a_golpark', 'Golpark Auto Stand', 22.5091, 88.3642, 'auto_stand', 'South', { aliases: ['Golpark Auto'] });
addNode('a_jadavpur8b', 'Jadavpur 8B Auto Stand', 22.4956, 88.3716, 'auto_stand', 'South', { aliases: ['Jadavpur Auto'] });
addNode('a_ballygunge', 'Ballygunge Phari Auto Stand', 22.5262, 88.3666, 'auto_stand', 'South', { aliases: ['Ballygunge Auto'] });
addNode('a_ruby', 'Ruby More Auto Stand', 22.5138, 88.4031, 'auto_stand', 'South', { aliases: ['Ruby Auto'] });
addNode('a_acropolis', 'Acropolis Auto Stand', 22.5142, 88.3872, 'auto_stand', 'South', { aliases: ['Kasba Auto'] });
addNode('a_parkcircus', 'Park Circus Auto Stand', 22.5426, 88.3666, 'auto_stand', 'Central', { aliases: ['Park Circus Auto'] });
addNode('a_moulali', 'Moulali Auto Stand', 22.5612, 88.3656, 'auto_stand', 'Central', { aliases: ['Moulali Auto'] });
addNode('a_ultadanga', 'Ultadanga Auto Stand', 22.5926, 88.3910, 'auto_stand', 'North', { aliases: ['Ultadanga Auto'] });
addNode('a_karunamoyee', 'Karunamoyee Auto Stand', 22.5852, 88.4239, 'auto_stand', 'East', { aliases: ['Karunamoyee Auto'] });
addNode('a_sectorv', 'Sector V Auto Stand', 22.5786, 88.4326, 'auto_stand', 'East', { aliases: ['Sector V Auto'] });
addNode('a_biswabangla', 'Newtown Gate Auto Stand', 22.5818, 88.4721, 'auto_stand', 'Newtown', { aliases: ['Newtown Auto'] });
addNode('a_nagerbazar', 'Nagerbazar Auto Stand', 22.6189, 88.4138, 'auto_stand', 'North', { aliases: ['Nagerbazar Auto'] });
addNode('a_dumdum', 'Dum Dum Auto Stand', 22.6209, 88.3935, 'auto_stand', 'North', { aliases: ['Dum Dum Auto'] });
addNode('a_airport', 'Airport Gate 2.5 Auto Stand', 22.6489, 88.4418, 'auto_stand', 'Airport', { aliases: ['Airport Auto'] });
addNode('a_tollygunge', 'Tollygunge Auto Stand', 22.4949, 88.3458, 'auto_stand', 'South', { aliases: ['Tollygunge Auto'] });
addNode('a_majerhat', 'Majerhat Auto Stand', 22.5155, 88.3271, 'auto_stand', 'Southwest', { aliases: ['Majerhat Auto'] });
addNode('a_behala', 'Behala Chowrasta Auto Stand', 22.4903, 88.3143, 'auto_stand', 'Southwest', { aliases: ['Behala Auto'] });
addNode('a_shyambazar', 'Shyambazar Auto Stand', 22.6009, 88.3733, 'auto_stand', 'North', { aliases: ['Shyambazar Auto'] });

// ============================================================================
// 2. EDGES (E) — Directed Multi-Graph Branches
// ============================================================================

const edges = [];
let edgeSeq = 1;

function addEdge(from, to, mode, routeId, routeName, opts = {}) {
  const u = nodeMap.get(from);
  const v = nodeMap.get(to);
  if (!u || !v) throw new Error(`Missing node in edge ${from} -> ${to}`);
  const straightKm = haversineKm(u, v);
  const detour = opts.detourFactor ?? (mode === 'metro' ? 1.08 : mode === 'rail' ? 1.1 : mode === 'walk' ? 1.15 : 1.24);
  const distanceKm = round(opts.distanceKm ?? Math.max(0.08, straightKm * detour), 2);
  const speedKmh =
    opts.speedKmh ??
    (mode === 'metro'
      ? 34
      : mode === 'rail'
      ? 38
      : mode === 'bus'
      ? opts.ac
        ? 19
        : 16
      : mode === 'auto'
      ? 18
      : 4.5);
  const dwellMin = opts.dwellMin ?? (mode === 'metro' ? 0.6 : mode === 'rail' ? 0.8 : mode === 'bus' ? 0.9 : mode === 'auto' ? 0.3 : 0);
  const timeMin = round(opts.timeMin ?? Math.max(mode === 'walk' ? 1.0 : 1.5, (distanceKm / speedKmh) * 60 + dwellMin), 1);

  const fareInr = round(opts.fareInr ?? 0, 1);

  edges.push({
    id: `e_${edgeSeq++}`,
    from,
    to,
    mode,
    routeId,
    routeName,
    lineColor: opts.lineColor || defaultColor(mode),
    baseTimeMin: timeMin,
    distanceKm,
    fareInr,
    boardingFareInr: round(opts.boardingFareInr ?? 0, 1),
    ac: opts.ac ?? mode === 'metro',
    luggageFriendly: opts.luggageFriendly ?? (mode === 'metro' || mode === 'rail' || opts.ac === true),
    frequencyMin: opts.frequencyMin ?? (mode === 'metro' ? 6 : mode === 'rail' ? 16 : mode === 'bus' ? 10 : mode === 'auto' ? 3 : 0),
    reliabilityScore: opts.reliabilityScore ?? (mode === 'metro' ? 0.96 : mode === 'rail' ? 0.78 : mode === 'auto' ? 0.74 : mode === 'bus' ? (opts.ac ? 0.76 : 0.64) : 0.99),
    corridor: opts.corridor || routeName,
    polyline: opts.polyline || null,
  });
}

function addCorridor(stationIds, mode, routeId, routeName, opts = {}) {
  for (let i = 0; i < stationIds.length - 1; i++) {
    const a = stationIds[i];
    const b = stationIds[i + 1];
    addEdge(a, b, mode, routeId, routeName, opts);
    if (opts.bidirectional !== false) {
      const revOpts = opts.polyline ? { ...opts, polyline: [...opts.polyline].reverse() } : opts;
      addEdge(b, a, mode, routeId, routeName, revOpts);
    }
  }
}

function defaultColor(mode) {
  switch (mode) {
    case 'metro': return '#0055A4';
    case 'rail': return '#5B4FCF';
    case 'bus': return '#D97706';
    case 'auto': return '#0D9488';
    case 'walk': return '#64748B';
    default: return '#334155';
  }
}

// --- Metro Lines (realistic incremental + boarding fare approximates Kolkata Metro slabs ₹5–₹25) ---
addCorridor(
  [
    'm_blue_dakshineswar', 'm_blue_baranagar', 'm_blue_noapara', 'm_blue_dumdum',
    'm_blue_belgachia', 'm_blue_shyambazar', 'm_blue_shobhabazar', 'm_blue_girishpark',
    'm_blue_mgroad', 'm_blue_central', 'm_blue_chandni', 'm_blue_esplanade',
    'm_blue_parkstreet', 'm_blue_maidan', 'm_blue_rabindrasadan', 'm_blue_netajibhavan',
    'm_blue_jatindas', 'm_blue_kalighat', 'm_blue_rabindrasarobar', 'm_blue_tollygunge',
    'm_blue_netaji', 'm_blue_suryasen', 'm_blue_gitanjali', 'm_blue_kavinazrul',
    'm_blue_shahidkhudiram', 'm_blue_kavisubhash',
  ],
  'metro',
  'metro_blue',
  'Metro Blue Line',
  { lineColor: '#0061B5', ac: true, boardingFareInr: 5, fareInr: 1.0, frequencyMin: 6, reliabilityScore: 0.97, corridor: 'Blue Line (NS)' }
);

addCorridor(
  [
    'm_green_howrahmaidan', 'm_green_howrah', 'm_green_mahakaran', 'm_blue_esplanade',
    'm_green_sealdah', 'm_green_phoolbagan', 'm_green_stadium', 'm_green_bengalchemical',
    'm_green_citycentre', 'm_green_centralpark', 'm_green_karunamoyee', 'm_green_sectorv',
  ],
  'metro',
  'metro_green',
  'Metro Green Line',
  { lineColor: '#059669', ac: true, boardingFareInr: 5, fareInr: 1.8, frequencyMin: 8, reliabilityScore: 0.96, corridor: 'Green Line (EW)' }
);

addCorridor(
  [
    'm_blue_kavisubhash', 'm_orange_satyajitray', 'm_orange_jyotirindra', 'm_orange_kavisukanta',
    'm_orange_ruby', 'm_orange_vipbazar', 'm_orange_ritwik', 'm_orange_barunsengupta',
    'm_orange_beleghata',
  ],
  'metro',
  'metro_orange',
  'Metro Orange Line',
  { lineColor: '#EA580C', ac: true, boardingFareInr: 5, fareInr: 2.5, frequencyMin: 12, reliabilityScore: 0.93, corridor: 'Orange Line (EM Bypass)' }
);

addCorridor(
  [
    'm_purple_joka', 'm_purple_thakurpukur', 'm_purple_sakherbazar', 'm_purple_behalachowrasta',
    'm_purple_behalabazar', 'm_purple_taratala', 'm_purple_majerhat',
  ],
  'metro',
  'metro_purple',
  'Metro Purple Line',
  { lineColor: '#7C3AED', ac: true, boardingFareInr: 5, fareInr: 2.5, frequencyMin: 14, reliabilityScore: 0.92, corridor: 'Purple Line (DH Rd)' }
);

addCorridor(
  ['m_blue_noapara', 'm_yellow_dumdumcantt', 'm_yellow_jessoreroad', 'm_yellow_airport'],
  'metro',
  'metro_yellow',
  'Metro Yellow Line',
  { lineColor: '#CA8A04', ac: true, boardingFareInr: 5, fareInr: 3.5, frequencyMin: 12, reliabilityScore: 0.93, corridor: 'Yellow Line (Airport)' }
);

// --- Suburban Railway Lines ---
addCorridor(
  ['r_santragachi', 'r_howrah', 'r_bally'],
  'rail',
  'rail_howrah',
  'Howrah Local Rail',
  { lineColor: '#4F46E5', ac: false, boardingFareInr: 5, fareInr: 0.8, frequencyMin: 14, reliabilityScore: 0.78, corridor: 'Howrah Main Line' }
);

addCorridor(
  ['r_sealdah', 'r_bidhannagar', 'r_dumdum', 'r_belgharia'],
  'rail',
  'rail_sealdah_main',
  'Sealdah Main Local',
  { lineColor: '#4F46E5', ac: false, boardingFareInr: 5, fareInr: 0.8, frequencyMin: 12, reliabilityScore: 0.80, corridor: 'Sealdah North' }
);

addCorridor(
  ['r_sealdah', 'r_parkcircus', 'r_ballygunge', 'r_dhakuria', 'r_jadavpur', 'r_baghajatin', 'r_garia', 'r_sonarpur'],
  'rail',
  'rail_sealdah_south',
  'Sealdah South Local',
  { lineColor: '#4338CA', ac: false, boardingFareInr: 5, fareInr: 0.7, frequencyMin: 15, reliabilityScore: 0.77, corridor: 'Sealdah South' }
);

addCorridor(
  ['r_ballygunge', 'r_lakegardens', 'r_tollygunge', 'r_majerhat', 'r_bracebridge'],
  'rail',
  'rail_circular',
  'Circular / Budge Budge Local',
  { lineColor: '#6366F1', ac: false, boardingFareInr: 5, fareInr: 1.0, frequencyMin: 22, reliabilityScore: 0.70, corridor: 'South Circular Rail' }
);

// --- Bus Corridors (Regular & AC — realistic Kolkata routes) ---
addCorridor(
  ['b_airport', 'b_kaikhali', 'b_chinar', 'b_ecopark', 'b_biswabangla', 'b_dlf', 'b_technopolis', 'b_karunamoyee'],
  'bus',
  'bus_vs2',
  'Bus VS-2 (Airport–Newtown–Sec V)',
  { lineColor: '#D97706', ac: false, boardingFareInr: 10, fareInr: 2.2, frequencyMin: 8, reliabilityScore: 0.66, corridor: 'VIP Rd / Newtown Arterial' }
);

addCorridor(
  ['b_airport', 'b_kaikhali', 'b_chinar', 'b_biswabangla', 'b_technopolis', 'b_chingrighata', 'b_sciencecity', 'b_ruby', 'b_garia5'],
  'bus',
  'bus_ac39',
  'AC Bus AC-39 (Airport–EM Bypass–Garia)',
  { lineColor: '#B45309', ac: true, luggageFriendly: true, speedKmh: 21, boardingFareInr: 20, fareInr: 5.5, frequencyMin: 12, reliabilityScore: 0.76, corridor: 'EM Bypass Expressway' }
);

addCorridor(
  ['b_biswabangla', 'b_dlf', 'b_technopolis', 'b_chingrighata', 'b_sciencecity', 'b_parkcircus', 'b_moulali', 'b_esplanade', 'b_howrah'],
  'bus',
  'bus_s12',
  'Bus S-12 (Newtown–Esplanade–Howrah)',
  { lineColor: '#D97706', ac: false, boardingFareInr: 10, fareInr: 2.0, frequencyMin: 9, reliabilityScore: 0.62, corridor: 'Maa Flyover / AJC Bose Rd' }
);

addCorridor(
  ['b_airport', 'b_kaikhali', 'b_nagerbazar', 'b_laketown', 'b_ultadanga', 'b_maniktala', 'b_shyambazar', 'b_howrah'],
  'bus',
  'bus_dn9',
  'Bus DN-9 (Airport–VIP Rd–Howrah)',
  { lineColor: '#F59E0B', ac: false, boardingFareInr: 10, fareInr: 2.0, frequencyMin: 10, reliabilityScore: 0.60, corridor: 'VIP Road / Ultadanga' }
);

addCorridor(
  ['b_dunlop', 'b_shyambazar', 'b_maniktala', 'b_kankurgachi', 'b_ultadanga', 'b_karunamoyee', 'b_technopolis'],
  'bus',
  'bus_215a',
  'Bus 215A (Dunlop–Ultadanga–Sec V)',
  { lineColor: '#D97706', ac: false, boardingFareInr: 8, fareInr: 1.8, frequencyMin: 11, reliabilityScore: 0.61, corridor: 'BT Rd / EM Bypass North' }
);

addCorridor(
  ['b_howrah', 'b_dalhousie', 'b_babughat', 'b_esplanade', 'b_parkstreet', 'b_exide', 'b_hazra', 'b_rashbehari', 'b_tollygunge', 'b_garia5'],
  'bus',
  'bus_s5',
  'Bus S-5 (Howrah–Esplanade–Garia)',
  { lineColor: '#D97706', ac: false, boardingFareInr: 10, fareInr: 1.8, frequencyMin: 8, reliabilityScore: 0.60, corridor: 'Chowringhee / SP Mukherjee Rd' }
);

addCorridor(
  ['b_howrah', 'b_nabanna', 'b_alipore', 'b_taratala', 'b_behala14'],
  'bus',
  'bus_ac4a',
  'AC Bus AC-4A (Howrah–Nabanna–Behala)',
  { lineColor: '#B45309', ac: true, luggageFriendly: true, speedKmh: 20, boardingFareInr: 20, fareInr: 5.0, frequencyMin: 15, reliabilityScore: 0.74, corridor: 'Vidyasagar Setu / DH Rd' }
);

addCorridor(
  ['b_garia5', 'b_kamalgazi', 'b_ruby', 'b_acropolis', 'b_gariahat', 'b_golpark', 'b_jadavpur8b'],
  'bus',
  'bus_s9',
  'Bus S-9 (Garia–Ruby–Gariahat–Jadavpur)',
  { lineColor: '#D97706', ac: false, boardingFareInr: 8, fareInr: 2.0, frequencyMin: 9, reliabilityScore: 0.64, corridor: 'South Cross Corridor' }
);

addCorridor(
  ['b_jadavpur8b', 'b_golpark', 'b_gariahat', 'b_parkcircus', 'b_moulali', 'b_sealdah', 'b_kankurgachi', 'b_ultadanga'],
  'bus',
  'bus_e1',
  'Bus E-1 (Jadavpur–Gariahat–Sealdah)',
  { lineColor: '#F59E0B', ac: false, boardingFareInr: 8, fareInr: 1.9, frequencyMin: 10, reliabilityScore: 0.61, corridor: 'Gariahat Rd / CIT Rd' }
);

addCorridor(
  ['b_howrah', 'b_esplanade', 'b_moulali', 'b_sealdah', 'b_kankurgachi', 'b_chingrighata', 'b_karunamoyee', 'b_technopolis'],
  'bus',
  'bus_st7',
  'AC Bus ST-7 (Howrah–Sealdah–Sector V)',
  { lineColor: '#B45309', ac: true, luggageFriendly: true, speedKmh: 19, boardingFareInr: 20, fareInr: 5.5, frequencyMin: 14, reliabilityScore: 0.74, corridor: 'Howrah–Sector V Express' }
);

addCorridor(
  ['b_esplanade', 'b_babughat', 'b_alipore', 'b_taratala', 'b_behala14'],
  'bus',
  'bus_230',
  'Bus 230 (Esplanade–Alipore–Behala)',
  { lineColor: '#D97706', ac: false, boardingFareInr: 8, fareInr: 2.0, frequencyMin: 10, reliabilityScore: 0.59, corridor: 'Alipore / Diamond Harbour Rd' }
);

addCorridor(
  ['b_dumdum', 'b_nagerbazar', 'b_kaikhali', 'b_airport'],
  'bus',
  'bus_30d',
  'Bus 30D (Dum Dum–Nagerbazar–Airport)',
  { lineColor: '#F59E0B', ac: false, boardingFareInr: 8, fareInr: 2.2, frequencyMin: 9, reliabilityScore: 0.63, corridor: 'Jessore Road' }
);

addCorridor(
  ['b_jadavpur8b', 'b_tollygunge', 'b_rashbehari', 'b_gariahat'],
  'bus',
  'bus_234',
  'Bus 234 (Jadavpur–Tollygunge–Gariahat)',
  { lineColor: '#D97706', ac: false, boardingFareInr: 8, fareInr: 2.0, frequencyMin: 10, reliabilityScore: 0.64, corridor: 'Prince Anwar Shah / Rashbehari' }
);

addCorridor(
  ['b_ruby', 'b_sciencecity', 'b_chingrighata', 'b_technopolis', 'b_biswabangla'],
  'bus',
  'bus_s24',
  'Bus S-24 (Ruby–EM Bypass–Newtown)',
  { lineColor: '#D97706', ac: false, boardingFareInr: 10, fareInr: 2.2, frequencyMin: 8, reliabilityScore: 0.65, corridor: 'EM Bypass Central' }
);

// --- Auto-Rickshaw Stands (Iconic short/medium Kolkata shared autos) ---
const autoRoutes = [
  ['a_gariahat', 'a_golpark', 'a_jadavpur8b', 'auto_south1', 'Auto: Gariahat–Golpark–Jadavpur 8B', 12],
  ['a_rashbehari', 'a_gariahat', 'a_ballygunge', 'auto_south2', 'Auto: Rashbehari–Gariahat–Ballygunge', 10],
  ['a_tollygunge', 'a_jadavpur8b', 'a_ruby', 'auto_south3', 'Auto: Tollygunge–Jadavpur–Ruby', 15],
  ['a_gariahat', 'a_acropolis', 'a_ruby', 'auto_south4', 'Auto: Gariahat–Acropolis–Ruby', 12],
  ['a_ballygunge', 'a_parkcircus', 'a_moulali', 'auto_central1', 'Auto: Ballygunge–Park Circus–Moulali', 12],
  ['a_ultadanga', 'a_karunamoyee', 'a_sectorv', 'auto_east1', 'Auto: Ultadanga–Karunamoyee–Sec V', 12],
  ['a_sectorv', 'a_biswabangla', null, 'auto_east2', 'Auto: Sector V–Biswa Bangla Gate', 15],
  ['a_dumdum', 'a_nagerbazar', 'a_airport', 'auto_north1', 'Auto: Dum Dum–Nagerbazar–Airport', 14],
  ['a_shyambazar', 'a_ultadanga', null, 'auto_north2', 'Auto: Shyambazar–Ultadanga', 10],
  ['a_tollygunge', 'a_rashbehari', null, 'auto_south5', 'Auto: Tollygunge–Rashbehari', 10],
  ['a_behala', 'a_majerhat', null, 'auto_sw1', 'Auto: Behala Chowrasta–Majerhat', 12],
];

for (const [n1, n2, n3, rId, rName, flatPerLeg] of autoRoutes) {
  const stops = [n1, n2, n3].filter(Boolean);
  addCorridor(stops, 'auto', rId, rName, {
    lineColor: '#0D9488',
    ac: false,
    luggageFriendly: false,
    boardingFareInr: 0,
    fareInr: flatPerLeg,
    frequencyMin: 3,
    reliabilityScore: 0.74,
    corridor: rName,
  });
}

// --- Explicit Inter-Modal Pedestrian Transfer Links ---
const explicitTransfers = [
  ['m_blue_esplanade', 'b_esplanade'],
  ['m_blue_parkstreet', 'b_parkstreet'],
  ['m_blue_rabindrasadan', 'b_exide'],
  ['m_blue_jatindas', 'b_hazra'],
  ['m_blue_kalighat', 'b_rashbehari'],
  ['m_blue_kalighat', 'a_rashbehari'],
  ['m_blue_rabindrasarobar', 'r_tollygunge'],
  ['m_blue_tollygunge', 'b_tollygunge'],
  ['m_blue_tollygunge', 'a_tollygunge'],
  ['m_blue_shyambazar', 'b_shyambazar'],
  ['m_blue_shyambazar', 'a_shyambazar'],
  ['m_blue_dumdum', 'r_dumdum'],
  ['m_blue_dumdum', 'b_dumdum'],
  ['m_blue_dumdum', 'a_dumdum'],
  ['m_blue_kavisubhash', 'r_garia'],
  ['m_blue_kavisubhash', 'b_garia5'],
  ['m_blue_kavinazrul', 'b_garia5'],
  ['m_green_howrah', 'r_howrah'],
  ['m_green_howrah', 'b_howrah'],
  ['r_howrah', 'b_howrah'],
  ['m_green_mahakaran', 'b_dalhousie'],
  ['m_green_sealdah', 'r_sealdah'],
  ['m_green_sealdah', 'b_sealdah'],
  ['r_sealdah', 'b_sealdah'],
  ['m_green_karunamoyee', 'b_karunamoyee'],
  ['m_green_karunamoyee', 'a_karunamoyee'],
  ['m_green_sectorv', 'b_technopolis'],
  ['m_green_sectorv', 'a_sectorv'],
  ['m_orange_ruby', 'b_ruby'],
  ['m_orange_ruby', 'a_ruby'],
  ['m_orange_barunsengupta', 'b_sciencecity'],
  ['m_purple_majerhat', 'r_majerhat'],
  ['m_purple_majerhat', 'a_majerhat'],
  ['m_purple_taratala', 'b_taratala'],
  ['m_purple_behalabazar', 'b_behala14'],
  ['m_purple_behalachowrasta', 'a_behala'],
  ['m_yellow_airport', 'b_airport'],
  ['m_yellow_airport', 'a_airport'],
  ['r_bidhannagar', 'b_ultadanga'],
  ['r_bidhannagar', 'a_ultadanga'],
  ['r_parkcircus', 'b_parkcircus'],
  ['r_parkcircus', 'a_parkcircus'],
  ['r_ballygunge', 'a_ballygunge'],
  ['r_ballygunge', 'b_gariahat'],
  ['r_jadavpur', 'b_jadavpur8b'],
  ['r_jadavpur', 'a_jadavpur8b'],
  ['r_garia', 'b_garia5'],
  ['b_gariahat', 'a_gariahat'],
  ['b_golpark', 'a_golpark'],
  ['b_jadavpur8b', 'a_jadavpur8b'],
  ['b_acropolis', 'a_acropolis'],
  ['b_ruby', 'a_ruby'],
  ['b_moulali', 'a_moulali'],
  ['b_parkcircus', 'a_parkcircus'],
  ['b_ultadanga', 'a_ultadanga'],
  ['b_karunamoyee', 'a_karunamoyee'],
  ['b_technopolis', 'a_sectorv'],
  ['b_biswabangla', 'a_biswabangla'],
  ['b_nagerbazar', 'a_nagerbazar'],
  ['b_airport', 'a_airport'],
  ['b_dumdum', 'a_dumdum'],
  ['b_tollygunge', 'a_tollygunge'],
  ['b_rashbehari', 'a_rashbehari'],
  ['b_shyambazar', 'a_shyambazar'],
  ['b_dalhousie', 'b_babughat'],
  ['m_green_phoolbagan', 'b_kankurgachi'],
  ['m_orange_beleghata', 'b_chingrighata'],
  ['b_esplanade', 'b_babughat'],
  ['r_bally', 'm_blue_dakshineswar'],
];

const transferPairSet = new Set();
for (const [u, v] of explicitTransfers) {
  const key = [u, v].sort().join('__');
  if (transferPairSet.has(key)) continue;
  transferPairSet.add(key);
  const nu = nodeMap.get(u);
  const nv = nodeMap.get(v);
  const distKm = haversineKm(nu, nv);
  const walkMin = round(Math.max(1.2, (distKm * 1.2) / 4.2 * 60), 1);
  addEdge(u, v, 'walk', 'walk_transfer', 'Walking Transfer', {
    distanceKm: round(Math.max(0.05, distKm * 1.2), 2),
    timeMin: walkMin,
    fareInr: 0,
    boardingFareInr: 0,
    ac: false,
    luggageFriendly: distKm < 0.45,
    frequencyMin: 0,
    reliabilityScore: 0.99,
    lineColor: '#64748B',
    corridor: 'Pedestrian Link',
  });
  addEdge(v, u, 'walk', 'walk_transfer', 'Walking Transfer', {
    distanceKm: round(Math.max(0.05, distKm * 1.2), 2),
    timeMin: walkMin,
    fareInr: 0,
    boardingFareInr: 0,
    ac: false,
    luggageFriendly: distKm < 0.45,
    frequencyMin: 0,
    reliabilityScore: 0.99,
    lineColor: '#64748B',
    corridor: 'Pedestrian Link',
  });
}

// ============================================================================
// 3. WRITE OUTPUT
// ============================================================================

const outDir = path.resolve(process.cwd(), 'data');
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'kolkata_network.json');

const payload = {
  city: 'Kolkata',
  version: '1.0.0',
  generatedAt: '2026-12-19T00:00:00Z',
  bounds: {
    minLat: 22.42,
    maxLat: 22.68,
    minLng: 88.26,
    maxLng: 88.50,
  },
  nodes,
  edges,
};

fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));

const modeCounts = {};
for (const e of edges) modeCounts[e.mode] = (modeCounts[e.mode] || 0) + 1;
console.log(`Generated ${outPath}`);
console.log(`Nodes (|V|): ${nodes.length}`);
console.log(`Edges (|E|): ${edges.length}`);
console.log(`Edges by mode:`, modeCounts);
