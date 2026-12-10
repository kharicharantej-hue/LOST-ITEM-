export const CAMPUS_ZONES = [
  'Science Library',
  'Engineering Hall',
  'Student Union',
  'Dining Commons',
  'Athletic Center',
  'Arts Quad',
  'Humanities Auditorium',
  'North Bus Stop',
] as const;

export type CampusZone = (typeof CAMPUS_ZONES)[number];

interface ZonePoint {
  x: number;
  y: number;
  pickupDesk: string;
}

const ZONE_COORDS: Record<string, ZonePoint> = {
  'Science Library': { x: 200, y: 180, pickupDesk: 'Science Library Front Desk (Level 1)' },
  'Engineering Hall': { x: 340, y: 150, pickupDesk: 'Engineering Commons Security Booth' },
  'Student Union': { x: 220, y: 310, pickupDesk: 'Student Union Lost & Found Desk (Room 104)' },
  'Dining Commons': { x: 110, y: 340, pickupDesk: 'Dining Commons Welcome Counter' },
  'Athletic Center': { x: 480, y: 390, pickupDesk: 'Athletic Center Equipment Check-In' },
  'Arts Quad': { x: 90, y: 200, pickupDesk: 'Campus Safety Kiosk — Arts Quad' },
  'Humanities Auditorium': { x: 150, y: 260, pickupDesk: 'Humanities Box Office & Desk' },
  'North Bus Stop': { x: 320, y: 60, pickupDesk: 'North Transit Hub Dispatch Window' },
};

export function computeLocationProximity(zoneA: string, zoneB: string): number {
  const aKey = findClosestZoneKey(zoneA);
  const bKey = findClosestZoneKey(zoneB);
  if (!aKey || !bKey) {
    return zoneA.trim().toLowerCase() === zoneB.trim().toLowerCase() ? 1 : 0.45;
  }
  if (aKey === bKey) return 1;
  const pA = ZONE_COORDS[aKey];
  const pB = ZONE_COORDS[bKey];
  const dist = Math.hypot(pA.x - pB.x, pA.y - pB.y);
  // Max campus diagonal ~ 520m
  return Math.max(0.1, Number((1 - dist / 520).toFixed(3)));
}

export function getPickupPointForZone(zone: string): string {
  const key = findClosestZoneKey(zone);
  if (key && ZONE_COORDS[key]) {
    return ZONE_COORDS[key].pickupDesk;
  }
  return 'Central Campus Safety Desk (Main Hall 101)';
}

function findClosestZoneKey(input: string): string | null {
  const clean = input.trim().toLowerCase();
  for (const key of Object.keys(ZONE_COORDS)) {
    if (key.toLowerCase() === clean || clean.includes(key.toLowerCase()) || key.toLowerCase().includes(clean)) {
      return key;
    }
  }
  return null;
}
