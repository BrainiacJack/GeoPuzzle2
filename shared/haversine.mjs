// Mean Earth radius in meters. The API treats a pin as reached when this distance is <= radiusM.
export function haversineMeters(lat1, lng1, lat2, lng2) {
  const earth = 6371000;
  const toRad = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Callers pass only the pins that are still open. A tie keeps the earlier pin.
// A non-finite coordinate or radius cannot win.
export function nearestPinWithinRadius(lat, lng, pins) {
  let best = null;
  let bestDistance = Infinity;
  for (const pin of pins) {
    if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lng) || !Number.isFinite(pin.radiusM)) continue;
    const distance = haversineMeters(lat, lng, pin.lat, pin.lng);
    if (distance <= pin.radiusM && distance < bestDistance) {
      best = pin;
      bestDistance = distance;
    }
  }
  return best;
}
