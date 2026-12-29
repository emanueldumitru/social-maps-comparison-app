// Where the sun and the moon stand. Short series, good to a fraction of a degree.
const { PI, sin, cos, tan, asin, acos, atan2 } = Math;
const RAD = PI / 180, TILT = RAD * 23.4397;
const days = (t) => t / 864e5 - 10957.5; // since noon on 1 January 2000
const equator = (l, b) => ({ ra: atan2(sin(l) * cos(TILT) - tan(b) * sin(TILT), cos(l)), dec: asin(sin(b) * cos(TILT) + cos(b) * sin(TILT) * sin(l)) });

function sun(d) {
  const m = RAD * (357.5291 + 0.98560028 * d), c = RAD * (1.9148 * sin(m) + 0.02 * sin(2 * m) + 0.0003 * sin(3 * m));
  return { ...equator(m + c + RAD * 102.9372 + PI, 0), dist: 149598000 };
}
function moon(d) {
  const l = RAD * (218.316 + 13.176396 * d), m = RAD * (134.963 + 13.064993 * d), f = RAD * (93.272 + 13.22935 * d);
  return { ...equator(l + RAD * 6.289 * sin(m), RAD * 5.128 * sin(f)), dist: 385001 - 20905 * cos(m) };
}
/** Height above the horizon and direction (0 = towards the equator's noon side, west positive), in degrees. */
function seen(body, d, lon, lat) {
  const h = RAD * (280.16 + 360.9856235 * d + lon) - body.ra, p = RAD * lat;
  const height = asin(sin(p) * sin(body.dec) + cos(p) * cos(body.dec) * cos(h));
  let side = atan2(sin(h), cos(h) * sin(p) - tan(body.dec) * cos(p)); // from the south, west positive
  if (lat < 0) side = atan2(sin(side - PI), cos(side - PI)); // the southern half of the world looks north
  return { height: height / RAD, side: side / RAD };
}

export function skyAt([lon, lat], t = Date.now()) {
  const d = days(t), s = sun(d), m = moon(d);
  const apart = acos(sin(s.dec) * sin(m.dec) + cos(s.dec) * cos(m.dec) * cos(s.ra - m.ra));
  const inc = atan2(s.dist * sin(apart), m.dist - s.dist * cos(apart));
  const turn = atan2(cos(s.dec) * sin(s.ra - m.ra), sin(s.dec) * cos(m.dec) - cos(s.dec) * sin(m.dec) * cos(s.ra - m.ra));
  return { sun: seen(s, d, lon, lat), moon: { ...seen(m, d, lon, lat), full: (1 + cos(inc)) / 2, waxing: turn < 0 } };
}
