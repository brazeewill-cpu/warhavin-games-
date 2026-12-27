// Z is up, and the fronts of the figures face -Y. Each piece stands on z = 0.
const steel = '#254755', iron = '#172e3e', brass = '#d89643', gold = '#ffcf65';
const jade = '#36dfae', enamel = '#11716e', stone = '#e8dbb9', wood = '#80492b';
const pearl = '#fcffe2';
const turn = Math.PI * 2;

function citadel(m) {
  m.post(0, 0, 0, .17, .96, .92, steel, 12);
  m.post(0, 0, .17, .49, .87, .81, stone, 12);
  m.post(0, 0, .49, .57, .88, .88, brass, 12);
  m.post(0, 0, .57, .68, .86, .82, enamel, 12);
  m.post(0, 0, .68, .81, .54, .44, steel);
  m.post(0, 0, .81, .9, .46, .47, gold);
  m.post(0, 0, .9, .94, .41, .41, iron);
  for (const x of [-.5, .5]) for (const y of [-.5, .5]) {
    m.post(x, y, 0, .12, .265, .26, iron, 8);
    m.post(x, y, .12, .72, .247, .205, '#bba580', 8);
    m.post(x, y, .72, .81, .25, .25, stone, 8);
    m.post(x, y, .81, .88, .27, .27, steel, 8);
    m.post(x, y, .85, .9, .276, .271, brass, 8);
    m.post(x, y, .88, 1.18, .27, .06, enamel, 8);
    m.post(x, y, 1.18, 1.31, .068, 0, gold, 8);
    for (const axis of [-1, 1]) m.box([x, y + axis * .217, .49], [.059, .033, .2], iron);
    m.box([x + Math.sign(x) * .217, y, .49], [.033, .059, .2], iron);
  }
  // Reinforced gate and stepped threshold, with a keystone at the lintel.
  m.box([0, -.957, .043], [.52, .22, .086], '#bba580');
  m.box([0, -.944, .104], [.43, .13, .054], stone);
  for (const side of [-1, 1]) {
    m.box([side * .207, -.884, .275], [.084, .1, .55], brass);
    m.box([side * .207, -.89, .51], [.13, .132, .11], stone);
    for (const y of [-.14, .14]) {
      m.box([side * .837, y, .323], [.083, .118, .205], steel);
      m.box([side * .88, y, .329], [.025, .054, .127], gold);
    }
  }
  m.rod([0, -.886, .539], [0, -.984, .539], .118, .087, gold, 4);
  m.rod([0, -.984, .539], [0, -1.021, .539], .063, .029, jade, 4);
  m.box([0, -.821, .29], [.46, .14, .58], steel);
  m.box([0, -.891, .218], [.29, .04, .436], iron);
  for (const x of [-.15, 0, .15]) m.box([x, -.92, .23], [.025, .042, .46], brass);
  m.box([0, -.91, .465], [.4, .05, .056], gold);

  // A hanging pennant identifies the keep on the reverse side.
  m.box([0, .863, .352], [.371, .061, .404], enamel);
  m.rod([-.242, .886, .545], [.242, .886, .545], .038, .038, gold, 8);
  m.rod([0, .889, .353], [0, .917, .353], .138, .109, gold, 4);
  m.rod([0, .917, .353], [0, .948, .353], .085, 0, jade, 4);

  // A two-tone faceted crystal with one high-lustre edge.
  for (let i = 0; i < 8; i++) {
    const edge = a => [.42 * Math.cos(a), .42 * Math.sin(a), 1.6];
    const a = edge(i * turn / 8), b = edge((i + 1) * turn / 8);
    m.face([a, b, [0, 0, 2.26]], i === 6 ? '#ddfff0' : i % 2 ? '#78ffd0' : jade);
    m.face([b, a, [0, 0, .91]], i % 2 ? '#089e8a' : '#14c7a0');
  }
}

function ooze(m, boss) {
  const rind = '#66a52f', gel = '#a7e643', light = '#dcff75', eye = '#172830';
  const h = boss ? .74 : .55;
  m.ball([0, 0, h], [.81, .74, h], gel, 22, 14);
  // Overlapping lobes form a puddle around the base.
  for (let i = 0; i < 7; i++) {
    const a = i * turn / 7, size = i % 2 ? .24 : .31;
    m.ball([.62 * Math.cos(a), .58 * Math.sin(a), .16], [size, size, .16], i % 2 ? gel : rind, 10, 6);
  }
  for (const side of [-1, 1]) {
    m.ball([side * .303, -.634, h * 1.28], [.102, .08, .153], eye, 8, 5);
    m.ball([side * .303 + .014, -.684, h * 1.28 + .069], [.044, .044, .044], pearl, 6, 4);
    m.ball([side * .46, -.585, h * .99], [.089, .047, .04], '#ebff7d', 6, 4);
    if (boss) {
      m.rod([side * .17, -.616, 1.044], [side * .4, -.51, 1.17], .049, .079, '#3b7028', 6);
      m.ball([side * .86, .15, h + side * .18], [.087, .086, .12], gel, 7, 4);
    }
  }
  m.rod([-.12, -.74, h], [.12, -.74, h], .032, .032, eye, 7);
  m.ball([-.32, -.295, h * 1.81], [.13, .093, .067], pearl, 8, 4);
  if (boss) {
    // The crown grows from the Flood itself, with suspended beads of sap.
    m.post(0, .035, 1.33, 1.56, .43, .53, rind);
    m.post(0, .035, 1.5, 1.59, .54, .56, light);
    for (let i = 0; i < 5; i++) {
      const a = i * turn / 5, x = Math.sin(a), y = -Math.cos(a);
      const tip = [.58 * x, .035 + .58 * y, i === 0 ? 2.075 : 1.93];
      m.rod([.354 * x, .035 + .354 * y, 1.54], tip, .193, .052, gel, 6);
      // Dark sockets and pointed amber seeds make the crown legible from behind.
      const socket = r => [r * x, .035 + r * y, 1.556];
      m.rod(socket(.51), socket(.6), .129, .104, '#3b7028', 4);
      m.rod(socket(.6), socket(.67), .081, 0, '#ffa42c', 4);
      m.ball(tip, [.093, .093, .11], light, 6, 4);
    }
  } else {
    m.ball([.14, .05, 1.11], [.123, .114, .165], light, 7, 5);
    m.ball([.27, .085, 1.4], [.068, .068, .085], gel, 6, 4);
  }
}

function beacon(m) {
  m.post(0, 0, 0, .13, .83, .79, steel, 12);
  m.post(0, 0, .13, .21, .79, .69, stone, 12);
  m.post(0, 0, .21, .245, .59, .59, brass, 12);
  m.post(0, 0, .245, .255, .525, .525, '#78685b', 12);
  for (let i = 0; i < 8; i++) {
    const angle = i * turn / 8;
    m.box([.42 * Math.cos(angle), .42 * Math.sin(angle), .272], [.15, .056, .035], pearl, angle);
  }
  m.post(0, 0, .255, .47, .305, .2, stone, 8);
  m.post(0, 0, .47, .55, .212, .212, brass, 8);
  m.post(0, 0, .55, 2.13, .069, .047, steel, 8);
  m.ball([0, 0, 2.15], [.094, .094, .115], gold, 8, 5);
  for (const z of [1.23, 1.97]) m.post(0, 0, z, z + .08, .089, .089, brass, 8);

  // Joined cloth panels with a forked fly and a pale woven band.
  const waves = [0, -.128, -.171, -.1, .023, .11, .063, -.061];
  for (let i = 0; i < waves.length - 1; i++) {
    const at = (n, u) => [.04 + .13 * (n - (n === 7 && u === .5 ? 1.6 : 0)), waves[n],
      1.245 + .775 * u - .076 * Math.sin(n * .65)];
    const bands = [0, .07, .5, .93, 1];
    for (let j = 0; j < bands.length - 1; j++) {
      const a = at(i, bands[j]), b = at(i + 1, bands[j]);
      const c = at(i + 1, bands[j + 1]), d = at(i, bands[j + 1]);
      const color = j === 0 || j === 3 ? '#ffec9a' : i === 2 ? pearl : '#ffa42c';
      for (const tri of [[a, b, d], [b, c, d]]) {
        m.face(tri, color);
        m.face([...tri].reverse(), color);
      }
    }
  }
}

function guard(m) {
  // Separated feet and a weighted back foot.
  for (const side of [-1, 1]) {
    const x = side * .16, y = side * .067;
    m.box([x, y - .04, .115], [.235, .34, .23], iron);
    m.post(x, y, .19, .485, .109, .126, '#76624c', 8);
    m.post(x, y, .205, .291, .135, .14, brass, 8);
  }
  m.post(0, 0, .37, .91, .343, .263, enamel, 8);
  m.post(0, 0, .51, .61, .335, .318, wood, 8);
  m.box([0, -.315, .56], [.14, .054, .12], gold);
  m.post(0, 0, .79, .96, .33, .253, steel, 8);
  m.post(0, 0, .9, .98, .324, .32, '#d86432', 8);
  for (const side of [-1, 1]) {
    m.rod([side * .28, 0, .83], [side * .465, -.204, .69], .118, .109, wood, 8);
    m.ball([side * .347, 0, .868], [.199, .204, .159], brass, 8, 4);
    m.ball([side * .471, -.221, .694], [.126, .122, .133], steel, 7, 4);
  }
  m.ball([0, -.024, 1.253], [.415, .38, .358], iron, 10, 6);
  for (const side of [-1, 1]) {
    m.box([side * .143, -.383, 1.225], [.064, .052, .132], '#b3fff1', side * .25);
    m.box([side * .334, -.183, 1.19], [.102, .264, .331], steel, side * .4);
  }
  m.ball([0, 0, 1.396], [.454, .437, .34], '#477884', 16, 10);
  // Raised crest running from the visor to the nape.
  for (let i = 0; i < 10; i++) {
    const at = a => [0, -.433 * Math.cos(a), 1.396 + .34 * Math.sin(a)];
    m.rod(at(i * Math.PI / 10), at((i + 1) * Math.PI / 10), .039, .039, brass, 6);
  }
  m.post(0, 0, 1.337, 1.4, .492, .483, gold, 12);
  m.box([0, -.403, 1.286], [.071, .067, .238], brass);
  m.rod([0, -.072, 1.674], [0, .06, 1.92], .084, .12, '#ff8f38', 7);
  m.rod([0, .06, 1.92], [0, .397, 1.845], .12, .07, '#e46932', 7);
  m.rod([0, .397, 1.845], [0, .554, 1.664], .07, 0, '#bc4425', 7);

  // Spear and a round shield echoing the citadel core.
  m.post(-.546, -.219, .035, 1.8, .043, .043, wood, 8);
  m.post(-.546, -.219, 1.663, 1.789, .068, .068, gold, 8);
  m.post(-.546, -.219, 1.789, 1.913, .044, .119, steel, 4);
  m.post(-.546, -.219, 1.913, 2.248, .119, 0, '#c0e4e4', 4);
  const shield = (back, front, r, color) => m.rod([.412, back, .683], [.412, front, .683], r, r, color, 12);
  shield(-.302, -.39, .391, brass);
  shield(-.39, -.416, .333, enamel);
  for (let i = 0; i < 8; i++) {
    const a = turn * i / 8;
    const at = (r, y) => [.412 + r * Math.cos(a), y, .683 + r * Math.sin(a)];
    m.rod(at(.359, -.385), at(.359, -.409), .024, .017, gold, 6);
    if (i % 2 === 0) m.rod(at(.162, -.419), at(.295, -.419), .048, 0, brass, 4);
  }
  shield(-.416, -.447, .178, gold);
  m.ball([.412, -.45, .683], [.141, .07, .148], jade, 6, 4);
}

function stones(m) {
  function crag(x, y, size, height, lean) {
    const ring = (z, scale) => [1, .91, .77, 1, .89, .81, .96].map((r, i) => {
      const angle = turn * i / 7 + lean;
      const radius = r * size * scale;
      return [x + radius * Math.cos(angle) + lean * z, y + radius * Math.sin(angle), z];
    });
    const base = ring(0, .98), shoulder = ring(height * .66, .84), top = ring(height, .52);
    m.face(base.slice().reverse(), '#384e56');
    m.face(top, '#b2c6bf');
    for (let i = 0; i < 7; i++) {
      const j = (i + 1) % 7;
      m.face([base[i], base[j], shoulder[j], shoulder[i]], i % 2 ? '#596d76' : steel);
      m.face([shoulder[i], shoulder[j], top[i]], '#7a9397');
      m.face([shoulder[j], top[j], top[i]], i % 2 ? '#95adae' : '#a9b9b7');
    }
  }
  crag(-.261, .21, .617, 1.15, -.12);
  crag(.353, -.063, .537, .79, .088);
  crag(-.316, -.446, .338, .422, .2);
  crag(.217, -.589, .209, .225, -.2);
}

function meadow(m) {
  for (let i = 0; i < 19; i++) {
    const a = i * turn / 19, dx = Math.cos(a), dy = Math.sin(a);
    const radius = .212 + .09 * (i % 4), height = .33 + .118 * (i % 5);
    const base = [[.045, 0], [0, .117], [-.045, 0], [0, -.117]].map(([u, v]) =>
      [dx * (radius + u) - dy * v, dy * (radius + u) + dx * v, 0]);
    const tip = [dx * (radius + .271), dy * (radius + .271), height];
    for (let j = 0; j < 4; j++) m.face([base[j], base[(j + 1) % 4], tip], ['#459046', '#83bf48', '#659f38'][i % 3]);
    m.face(base.reverse(), '#367344');
  }
  for (const [x, y, h] of [[.14, .15, 1.07], [-.225, -.093, .797], [.313, -.23, .644]]) {
    m.post(x, y, 0, h, .04, .026, '#378050', 5);
    for (let i = 0; i < 5; i++) {
      const a = i * turn / 5;
      m.ball([x + Math.cos(a) * .122, y + Math.sin(a) * .122, h], [.086, .084, .053], pearl, 6, 4);
    }
    m.ball([x, y, h + .03], [.089, .089, .079], gold, 6, 4);
  }
}

function pond(m) {
  m.post(0, 0, 0, .101, .979, .966, '#326b85', 16);
  m.post(0, 0, .101, .147, .966, .912, '#5caeca', 16);
  for (const [x, y, r] of [[-.331, .218, .424], [.372, -.169, .332]]) {
    const arc = (i, scale) => [x + r * scale * Math.cos(turn * i / 14), y + r * scale * Math.sin(turn * i / 14), .16];
    for (let i = 1; i < 14; i++) {
      m.face([[x, y, .16], arc(i, 1), arc(i + 1, 1)], i % 3 ? '#62ac64' : '#70ba73');
      if (i % 6 < 4) m.rod(arc(i, 1.21), arc(i + 1, 1.21), .016, .016, '#c6f8fa', 4);
    }
  }
  for (let i = 0; i < 8; i++) {
    const a = i * turn / 8;
    m.rod([-.331, .218, .16], [-.331 + .244 * Math.cos(a), .218 + .244 * Math.sin(a), .362], .086, 0, i % 2 ? '#fff2cf' : '#ffb6b8', 6);
  }
  m.ball([-.331, .218, .287], [.118, .118, .115], gold, 8, 4);
}

export function buildWorld(m, type) {
  switch (type) {
    case 'home': return citadel(m);
    case 'flood': return ooze(m, true);
    case 'neutral': return beacon(m);
    case 'soldier': return guard(m);
    case 'slime': return ooze(m, false);
    case 'rock': return stones(m);
    case 'grass': return meadow(m);
    case 'water': return pond(m);
    default: throw new RangeError('Unknown world model');
  }
}
