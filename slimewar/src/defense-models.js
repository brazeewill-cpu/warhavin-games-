// Grove engineering kit. +Z is up, the entrance faces -Y. All dimensions
// are local to a two-unit tile. Moving parts share a pin or a barrel axis.
const steel = '#254451', rim = '#527681', iron = '#142b3b';
const brass = '#e7a343', gold = '#ffdc7a', stone = '#dddbb3';
const enamel = '#168578', jade = '#45c49b', mint = '#c5ffca';
const wood = '#a95a33', oak = '#d4904b', bark = '#623c31';
const cyan = '#53e8ff', ice = '#e3ffff', blue = '#218bb4';
const sides = [-1, 1];

function radial(count, radius, place) {
  for (let i = 0; i < count; i++) {
    const a = i * Math.PI * 2 / count;
    place(radius * Math.cos(a), radius * Math.sin(a), a);
  }
}

function footing(m, accent) {
  m.post(0, 0, 0, .12, .88, .85, steel, 12);
  m.post(0, 0, .12, .3, .84, .76, stone, 12);
  m.post(0, 0, .3, .37, .78, .78, brass, 12);
  m.post(0, 0, .37, .46, .78, .69, accent, 12);
  m.post(0, 0, .46, .5, .57, .57, iron, 12);
  radial(8, .67, (x, y) => m.post(x, y, .44, .49, .048, .04, gold, 6));
}

// All bands on a barrel use the same local coordinate, including its bore.
function barrel(m, origin, axis) {
  const at = t => origin.map((v, i) => v + t * axis[i]);
  return (a, b, r, s, color) => m.rod(at(a), at(b), r, s, color, 12);
}

function sprout(m) {
  footing(m, enamel);
  m.post(0, 0, .5, .72, .48, .4, rim);
  m.ball([-.12, 0, .96], [.52, .5, .49], enamel, 12);
  // The two seed leaves emerge behind the breech.
  for (const side of sides) {
    m.rod([-.4, side * .1, 1], [-.66, side * .29, 1.39], .06, .16, jade, 5);
    m.rod([-.66, side * .29, 1.39], [-.73, side * .32, 1.68], .16, 0, '#b7ed59', 5);
    m.rod([-.1, side * .42, .94], [-.1, side * .54, .94], .24, .21, brass);
    m.rod([-.1, side * .54, .94], [-.1, side * .58, .94], .13, .1, mint);
  }
  m.lathe([-.08, 0, .99], [.86, -.12, .63], [
    [.22, 0], [.22, .31, steel], [.4, .28, steel], [.4, .31, brass],
    [.5, .29, jade], [.5, .25, gold], [.74, .201, steel], [.78, .27, brass],
    [.84, .28, gold], [.96, .28, enamel], [1, .25, jade], [1, .195, brass],
    [.97, .17, iron], [.82, .155, steel], [.82, .108, iron], [.86, 0, '#b7ed59'],
  ]);
  for (const side of sides) {
    // Twin hinge plates carry the breech on the rotating pedestal.
    m.rod([-.1, side * .39, .56], [-.1, side * .48, .94], .126, .17, steel, 6);
    m.rod([-.1, side * .58, .94], [-.1, side * .62, .94], .063, .05, enamel, 6);
  }
}

function frost(m) {
  footing(m, blue);
  m.post(0, 0, .5, .77, .32, .47, steel, 6);
  m.post(0, 0, .77, .83, .48, .49, gold, 6);
  radial(6, .51, (x, y) => {
    m.rod([x * .6, y * .6, .64], [x, y, 1.03], .06, .14, blue, 5);
    m.rod([x, y, 1.03], [x * 1.29, y * 1.29, 1.31], .14, 0, ice, 5);
  });
  // Stagger the shoulders of the crystal to split each facet into a kite.
  const ring = (i, r, z) => [r * Math.cos(i * Math.PI / 3), r * Math.sin(i * Math.PI / 3), z];
  const shoulder = i => ring(i, .39, i % 2 ? 1.55 : 1.77);
  for (let i = 0; i < 6; i++) {
    const a = ring(i, .42, 1.23), b = ring(i + 1, .42, 1.23);
    const c = shoulder(i + 1), d = shoulder(i);
    m.face([b, a, [0, 0, .78]], i % 2 ? blue : '#176899');
    m.face([a, b, d], i % 2 ? '#28b6e8' : cyan);
    m.face([b, c, d], i % 2 ? cyan : '#a8f7ff');
    m.face([d, c, [0, 0, 2.24]], i % 2 ? ice : '#88efff');
    // Forked lower prongs surround the suspended core.
    const root = ring(i, .603, 1.176);
    m.rod(root, ring(i, .81, 1.29), .073, 0, cyan, 5);
    m.rod(ring(i, .366, .79), ring(i, .39, .862), .101, .106, gold, 6);
  }
}

function mortar(m) {
  footing(m, '#bd5028');
  m.lathe([.13, .02, .8], [-.46, -.29, 1.03], [
    [-.2, 0], [-.2, .36, steel], [.2, .34, steel], [.2, .4, brass],
    [.38, .4, '#dc572b'], [.42, .36, brass], [.42, .32, iron],
    [.57, .305, steel], [.57, .34, brass], [.66, .34, gold], [.66, .3, steel],
    [.74, .29, steel], [.79, .413, brass], [.96, .44, '#ee7833'],
    [1, .45, brass], [1.04, .417, gold], [1.04, .32, gold],
    [.99, .285, rim], [.8, .263, iron], [.77, .215, '#972d1c'],
    [.77, .105, '#ff4c1b'], [.79, 0, '#ffdb55'],
  ]);
  for (const s of sides) {
    m.box([s * .44, 0, .54], [.24, .68, .12], brass);
    for (const y of [-.193, .193]) {
      m.rod([s * .52, y, .677], [s * .56, y, .677], .049, .042, gold, 6);
    }
    m.box([s * .44, 0, .7], [.18, .59, .47], wood);
    m.rod([0, 0, .94], [s * .59, 0, .94], .23, .23, rim);
    m.rod([s * .59, 0, .94], [s * .63, 0, .94], .16, .14, brass, 6);
  }
  for (const x of [-.18, .09, .36]) m.ball([x, -.49, .58], [.13, .13, .13], iron, 8, 4);
}

function barracks(m) {
  m.box([0, 0, .11], [1.64, 1.36, .22], rim);
  m.box([0, 0, .59], [1.45, 1.15, .76], stone);
  for (let step = 0; step < 3; step++) {
    m.box([0, -.71 + step * .065, .055 + step * .1],
      [.94 - step * .08, .46 - step * .11, .11], step === 0 ? steel : rim);
  }
  for (const y of [-.68, .68]) {
    for (const side of sides) {
      m.rod([0, y, 1.7], [side * .845, y, 1.052], .045, .049, brass, 6);
    }
  }
  m.box([0, -.595, .58], [.51, .065, .7], bark);
  for (const s of sides) {
    m.box([s * .12, -.63, .58], [.2, .06, .51], wood);
    m.box([s * .055, -.675, .57], [.044, .04, .06], gold);
    for (const t of sides) {
      m.box([s * .68, t * .54, .62], [.12, .15, .84], bark);
      m.box([s * .729, t * .21, .6], [.03, .28, .39], steel);
      m.box([s * .746, t * .21, .6], [.02, .17, .27], gold);
      m.box([s * .758, t * .21, .6], [.02, .2, .032], bark);
      m.box([s * .758, t * .21, .6], [.02, .028, .29], bark);
    }
    m.box([s * .46, -.585, .6], [.2, .055, .31], enamel);
    const y = s * .58;
    m.face([[s * .75, y, .96], [-s * .75, y, .96], [0, y, 1.66]], oak);
    m.box([0, y, .98], [1.6, .12, .12], bark);
    // Each overlapping course of shingles is a separate solid strip.
    for (let i = 0; i < 4; i++) {
      const x = s * (.84 - i * .21), z = 1.06 + i * .16;
      // Offset seams on alternate courses, following the slope of the roof.
      for (let j = -2; j <= 2; j++) {
        const y = .26 * j + (i % 2 ? .064 : -.064);
        m.rod([x, y, z], [x - s * .214, y, z + .154], .014, .014, steel, 4);
      }
      const a = [x, -.72, z], b = [x - s * .25, -.72, z + .18];
      const c = [b[0], .72, b[2]], d = [x, .72, z];
      const strip = s === 1 ? [a, d, c, b] : [a, b, c, d];
      const bottom = strip.map(([u, v, w]) => [u, v, w - .09]);
      m.face(strip, i % 2 ? '#247875' : '#235f66');
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        m.face([strip[j], bottom[j], bottom[k], strip[k]], steel);
      }
      m.face(bottom.reverse(), steel);
    }
  }
  // Cross braces frame the rear window under the gable.
  for (const side of sides) {
    m.rod([side * .61, .584, .26], [side * .23, .584, .93], .048, .048, bark, 6);
  }
  m.box([0, .587, .628], [.43, .065, .435], bark);
  m.box([0, .622, .628], [.31, .036, .33], gold);
  m.box([0, .65, .628], [.041, .026, .36], bark);
  m.box([0, .65, .628], [.34, .026, .041], bark);
  m.box([0, .645, .411], [.5, .13, .082], oak);
  m.rod([0, .57, 1.215], [0, .61, 1.215], .15, .15, bark, 8);
  m.rod([0, .61, 1.215], [0, .63, 1.215], .104, .104, gold, 8);
  m.box([0, 0, 1.71], [.13, 1.52, .12], brass);
  m.box([0, -.6, 1.18], [.76, .08, .16], steel);
  for (let i = -2; i <= 2; i++) m.box([i * .145, -.65, 1.18], [.08, .03, .09], gold);
  m.post(-.42, .33, 1.3, 1.86, .14, .14, bark, 6);
  m.post(-.42, .33, 1.82, 1.92, .17, .17, brass, 6);
  m.post(-.42, .33, 1.92, 1.93, .11, .11, iron, 6);
}

function foundry(m) {
  footing(m, rim);
  m.box([0, 0, .83], [1.11, .97, .76], steel);
  for (const s of sides) {
    m.box([s * .53, -.3, .86], [.13, .47, .83], brass);
    // Open flues with ceramic liners and rolled brass lips.
    m.lathe([s * .43, .32, 0], [0, 0, 1], [
      [1.08, 0], [1.08, .217, steel], [1.28, .207, rim], [1.31, .174, brass],
      [1.68, .143, steel], [1.71, .195, brass], [1.79, .195, brass],
      [1.815, .164, gold], [1.815, .121, gold], [1.6, .105, iron], [1.6, 0, '#ee6029'],
    ], 10);
    // Return pipes from the stacks to the furnace.
    const pipe = [[.49, .32, 1.46], [.682, .32, 1.46], [.733, .32, 1.386],
      [.733, .32, .797], [.733, .234, .711], [.5, .234, .711]];
    let last;
    for (const [x,y,z] of pipe) {
      const point = [s*x,y,z];
      if (last) m.rod(last, point, .064, .064, '#d89643', 8);
      last = point;
    }
    for (const z of [.88, 1.29]) m.post(s*.733, .32, z, z+.07, .084, .084, gold, 8);
  }
  m.box([0, .49, .842], [.62, .055, .48], iron);
  for (const z of [.71, .84, .97]) {
    m.box([0, .52, z], [.5, .028, .066], '#ff6c26');
    m.box([0, .544, z + .042], [.54, .077, .044], rim);
  }
  m.lathe([0, 0, .86], [0, -1, 0], [
    [.454, 0], [.454, .349, steel], [.57, .35, brass], [.62, .316, gold],
    [.62, .265, brass], [.522, .238, iron], [.522, .14, '#ff6c26'], [.542, 0, gold],
  ], 12);
  for (const x of [-.132, 0, .132]) {
    m.box([x, -.589, .86], [.041, .052, x ? .466 : .55], steel);
  }
  radial(8, .298, (x, z) => m.rod([x, -.616, .86+z], [x, -.648, .86+z], .023, .019, iron, 6));
  // The prism matches the material used in deployed wards.
  m.post(0, -.12, 1.21, 1.33, .36, .37, brass, 8);
  m.post(0, -.12, 1.33, 1.6, .19, .31, blue, 5);
  m.post(0, -.12, 1.6, 1.96, .31, 0, cyan, 5);
}

function terrainWorks(m) {
  footing(m, brass);
  m.box([-.28, 0, .72], [.72, .81, .54], steel);
  for (const x of [-.46, -.28, -.1]) {
    m.box([x, .413, .718], [.109, .046, .249], iron);
    m.box([x, .439, .718], [.061, .025, .186], brass);
  }
  m.box([-.28, -.411, .735], [.618, .054, .382], iron);
  for (const s of sides) {
    m.box([-.28 + s * .136, -.445, .735], [.236, .027, .275], cyan);
    m.box([-.28 + s * .136, -.462, .838], [.231, .014, .043], ice);
  }
  m.box([-.28, -.485, .565], [.62, .148, .063], brass);
  m.box([-.28, 0, 1], [.81, .92, .1], brass);
  for (const s of sides) {
    m.box([-.28, s * .21, 1.42], [.21, .13, .79], brass);
    m.rod([-.56, s * .34, .86], [-.28, s * .21, 1.52], .066, .066, iron, 6);
    // Lattice boom carries the pulley between two braced rails.
    for (const z of [1.75, 1.93]) m.box([.11, s * .15, z], [1.53, .1, .067], brass);
    const joint = i => [-.61 + i * .146, s * .15, i % 2 ? 1.93 : 1.75];
    for (let i = 0; i < 10; i++) m.rod(joint(i), joint(i+1), .029, .029, steel, 5);
    m.rod([-.28, s*.206, 1.83], [-.28, s*.268, 1.83], .138, .138, iron, 10);
    m.rod([-.28, s*.268, 1.83], [-.28, s*.299, 1.83], .09, .079, gold, 6);
    m.rod([-.29, s * .15, 2.1], [.7, s * .15, 1.88], .025, .025, steel, 5);
    m.rod([.62, s * .084, 1.77], [.62, s * .084, .98], .024, .024, steel, 5);
  }
  m.box([-.28, 0, 1.98], [.14, .34, .35], rim);
  m.box([-.59, 0, 1.68], [.31, .53, .36], steel);
  m.rod([.63, -.23, 1.82], [.63, .23, 1.82], .16, .16, iron);
  m.rod([.63, -.26, 1.82], [.63, .26, 1.82], .085, .085, gold);
  // Suspended tamping head, with a steel sole.
  m.post(.62, 0, .89, 1.03, .3, .18, gold, 8);
  m.post(.62, 0, .77, .89, .31, .3, '#ea7129', 8);
  m.post(.62, 0, .7, .77, .31, .31, iron, 8);
}

function stormCoil(m) {
  const violet = '#8152b4', spark = '#fff198';
  footing(m, violet);
  for (const s of sides) {
    const x = s * .43;
    m.post(x, 0, .42, .71, .28, .22, steel, 8);
    m.post(x, 0, .71, 1.63, .11, .11, gold, 8);
    for (let i = 0; i < 4; i++) {
      const z = .73 + i * .19;
      m.post(x, 0, z, z + .11, .25, .19, i % 2 ? '#bf84f2' : violet, 10);
    }
    // A continuous copper winding wraps each insulator, mirrored on the pair.
    const turn = i => {
      const angle = i * Math.PI / 5;
      const point = (r, dz) => [x + s * r * Math.cos(angle), r * Math.sin(angle), .694 + .019 * i + dz];
      const ring = [point(.292, 0), point(.264, -.028), point(.236, 0), point(.264, .028)];
      return s < 0 ? ring.reverse() : ring;
    };
    let previous = turn(0);
    m.face([...previous].reverse(), brass);
    for (let i = 1; i <= 40; i++) {
      const next = turn(i);
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        m.face([previous[j], previous[k], next[k], next[j]], '#d89643');
      }
      previous = next;
    }
    m.face(previous, brass);
    for (const z of [.694, 1.454]) {
      m.rod([x + s * .15, 0, z], [x + s * .291, 0, z], .046, .039, gold, 6);
    }
    m.post(x, 0, 1.442, 1.518, .199, .234, brass, 10);
    m.ball([x, 0, 1.7], [.26, .26, .26], '#d9baff', 10, 6);
  }
  const arc = [[-.4, 0, 1.71], [-.06, 0, 1.98], [.01, 0, 1.5], [.42, 0, 1.75]];
  for (let i = 1; i < arc.length; i++) m.rod(arc[i - 1], arc[i], .054, .054, spark, 5);
  m.post(0, -.35, .48, .7, .15, .12, brass, 6);
  m.post(0, -.35, .7, .87, .12, 0, spark, 6);
}

function mender(m) {
  footing(m, enamel);
  m.box([0, 0, .94], [1, .92, .93], enamel);
  for (const s of sides) {
    // Matching medallions face both approaches to the station.
    m.lathe([0, 0, 1.02], [0, s, 0], [
      [.43, 0], [.43, .343, steel], [.506, .343, brass], [.534, .312, gold],
      [.534, .284, jade], [.516, .27, steel], [.516, 0, '#11716e'],
    ]);
    for (const x of [-.434, .434]) {
      m.box([x, s*.445, 1.015], [.067, .068, .69], steel);
      for (const z of [.756, 1.282]) m.box([x, s*.483, z], [.073, .034, .07], gold);
    }
  }
  m.box([0, 0, .6], [1.08, .99, .15], jade);
  m.box([0, 0, 1.41], [1.12, 1.04, .12], brass);
  m.box([0, 0, 1.51], [1.04, .98, .14], enamel);
  for (const s of sides) {
    const x = s * .61;
    m.post(x, 0, .4, .65, .18, .17, steel, 8);
    m.post(x, 0, .65, 1.15, .14, .14, mint, 8);
    for (const z of [.675, .849, 1.061]) m.post(x, 0, z, z+.042, .156, .156, jade, 8);
    m.post(x, 0, 1.24, 1.337, .112, .057, brass, 8);
    m.ball([x, 0, 1.348], [.081, .081, .08], mint, 8, 4);
    m.post(x, 0, 1.15, 1.24, .17, .17, brass, 8);
    m.rod([x, 0, 1.24], [s * .44, 0, 1.38], .065, .065, rim, 6);
    m.box([0, s * .542, 1.02], [.163, .064, .476], mint);
    m.box([0, s * .542, 1.02], [.476, .061, .163], mint);
  }
  m.box([0, 0, 1.63], [.24, .76, .12], mint);
  m.box([0, 0, 1.63], [.76, .24, .11], mint);
}

function signalSpire(m) {
  footing(m, blue);
  radial(3, .5, (x, y, a) => {
    m.rod([x, y, .46], [0, 0, 1.77], .105, .065, steel, 6);
    const next = a + 2 * Math.PI / 3;
    m.rod([x, y, .52], [Math.cos(next) * .27, Math.sin(next) * .27, 1.05], .045, .045, brass, 6);
  });
  m.post(0, 0, .98, 1.08, .38, .35, rim, 9);
  m.post(0, 0, 1.45, 1.58, .23, .23, brass, 9);
  m.post(0, 0, .5, 1.48, .079, .079, cyan, 8);
  m.post(0, 0, 1.08, 1.164, .327, .254, brass, 9);
  m.ball([0, 0, 1.8], [.25, .25, .25], cyan, 12, 8);
  // Four curved receivers, each fastened to the mast at its lower tip.
  for (const s of sides) {
    for (const r of [.45, .71]) {
      const point = (a, radius = r, y = 0) =>
        [s * Math.cos(a) * radius, y, 1.75 + Math.sin(a) * radius];
      m.rod([0, 0, 1.106], point(-.72), .057, .041, steel, 6);
      // Share each hexagonal cross-section. Reflecting the receiver
      // reverses winding, so flip its faces to keep both arcs visible.
      const face = (points, color) => m.face(s < 0 ? points.reverse() : points, color);
      const section = a => [
        point(a, r - .048), point(a, r - .02, -.054), point(a, r + .043, -.054),
        point(a, r + .082), point(a, r + .043, .054), point(a, r - .02, .054),
      ];
      let previous = section(-.72);
      face([...previous].reverse(), blue);
      for (let i = 1; i <= 10; i++) {
        const next = section(-.72 + i * .144);
        for (let j = 0; j < 6; j++) {
          const k = (j + 1) % 6;
          face([previous[j], previous[k], next[k], next[j]], j === 2 || j === 3 ? blue : ice);
        }
        previous = next;
      }
      face(previous, blue);
      for (const angle of [-.72, .72]) {
        const [x,y,z] = point(angle);
        m.rod([x,y-.076,z], [x,y+.076,z], .086, .086, brass, 8);
        m.rod([x,y-.09,z], [x,y+.09,z], .043, .043, cyan, 6);
      }
    }
  }
}

function barricade(m, ward) {
  m.box([0, 0, .1], [1.74, .84, .2], steel);
  for (const s of sides) {
    m.box([s * .58, 0, .18], [.34, 1.16, .22], ward ? rim : stone);
    m.rod([s * .58, .52, .27], [s * .58, 0, .88], .1, .075, ward ? brass : bark, 6);
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * .34, z = 1.09 + (2 - Math.abs(i)) * .16;
    const paint = ward ? (i % 2 ? blue : cyan) : (i % 2 ? wood : oak);
    m.post(x, 0, .17, z, .184, .18, paint, 8);
    m.post(x, 0, z - .05, z + .03, .184, .184, ward ? brass : bark, 8);
    m.post(x, 0, z + .03, z + .35, .18, 0, ward ? ice : '#f7cc89', 8);
  }
  for (const s of sides) {
    for (const z of [.41, .91]) {
      m.box([0, s * .18, z], [1.7, .11, .15], steel);
      for (let i = -2; i <= 2; i++) m.box([i * .34, s * .246, z], [.07, .035, .07], gold);
    }
  }
  if (ward) {
    const seal = barrel(m, [0, 0, .69], [0, -1, 0]);
    seal(.2, .29, .41, .37, brass);
    seal(.29, .32, .31, .3, iron);
    seal(.32, .44, .22, 0, cyan);
  }
}

export function buildDefense(m, type) {
  switch (type) {
    case 'bolt': return sprout(m);
    case 'frost': return frost(m);
    case 'mortar': return mortar(m);
    case 'barracks': return barracks(m);
    case 'foundry': return foundry(m);
    case 'terraform': return terrainWorks(m);
    case 'arc': return stormCoil(m);
    case 'medic': return mender(m);
    case 'relay': return signalSpire(m);
    case 'barrier': return barricade(m, false);
    case 'ward': return barricade(m, true);
    default: throw new RangeError('Unknown defense model.');
  }
}
