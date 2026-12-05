// Layout of the India map overlay. Coordinates are "board points": the 927 x 935 pt crop of the printed board
// (PDF page coordinates x 1338..2265, y 0..935). web/assets/map.jpg is that crop rendered at 1.75x (1623 x 1637 px),
// so the SVG viewBox (MAP_W x MAP_H) maps 1:1 to board points and the artwork stays sharp at any size.
import { assetPath } from './lib/assets.js'
export const MAP_W = 927
export const MAP_H = 935
export const MAP_IMG = assetPath('map.jpg')
export type Pt = [number, number]

/** Centre of each printed order token (ids as in the engine). */
export const ORDER_POS: Record<string, Pt> = {
  punjab_1: [155, 72],
  delhi_1: [369, 60],
  delhi_2: [509, 108],
  delhi_3: [319, 128],
  bengal_1: [692, 212],
  bengal_2: [845, 306],
  maratha_1: [528, 210],
  maratha_2: [373, 314],
  maratha_3: [609, 380],
  bombay_1: [191, 178],
  bombay_2: [255, 306],
  bombay_3: [170, 402],
  hyderabad_1: [469, 508],
  mysore_1: [287, 577],
  mysore_2: [347, 663],
  madras_1: [493, 662],
  madras_2: [448, 740],
}
/** Centre of each region's printed octagon (tower stack / Company seal / flag / unrest sit around it). */
export const DOME_POS: Record<string, Pt> = {
  punjab: [47, 86],
  delhi: [569, 62],
  bengal: [807, 200],
  maratha: [426, 198],
  bombay: [202, 490],
  hyderabad: [337, 505],
  mysore: [245, 690],
  madras: [447, 815],
}
/** Where the region's loot / control token sits, relative to its dome: clear of the printed export crates, the order ovals and the unrest cubes. */
export const LOOT_OFF: Record<string, Pt> = {
  punjab: [56, 30], delhi: [52, 54], bengal: [-52, 34], maratha: [-52, 34], bombay: [52, 34], hyderabad: [48, 54], mysore: [52, 34], madras: [-52, 34],
}
/** A clear spot inside each region (Elephant arrows start/end here; name tags hang here). */
export const REGION_CENTER: Record<string, Pt> = {
  punjab: [105, 130],
  delhi: [440, 95],
  bengal: [775, 120],
  maratha: [500, 285],
  bombay: [140, 330],
  hyderabad: [415, 450],
  mysore: [330, 755],
  madras: [435, 615],
}
/** Printed export (crate) icons per region, for reference only. */
export const HOME_PORT_ORDER: Record<string, string> = { bombay: 'bombay_3', madras: 'madras_1', bengal: 'bengal_2' }

/** Sea zones: label spot, printed storm icon, and a tray (rect) where ships are laid out left to right. */
export const ZONE_POS: Record<string, Pt> = { W: [67, 650], S: [597, 740], E: [752, 535] }
export const STORM_POS: Record<string, Pt> = { W: [102, 610], S: [627, 695], E: [772, 490] }
export const ZONE_TRAY: Record<string, { x: number; y: number; w: number; h: number; cols: number }> = {
  W: { x: 8, y: 700, w: 196, h: 104, cols: 5 },
  S: { x: 556, y: 790, w: 224, h: 104, cols: 6 },
  E: { x: 690, y: 566, w: 228, h: 104, cols: 6 },
}
export const ZONE_NAME: Record<string, string> = { W: 'West Indian Sea', S: 'South Indian Sea', E: 'East Indian Sea' }

/** Region outlines traced from the artwork (used for hover / click / target highlighting). */
export const REGION_PATH: Record<string, string> = {
  punjab: 'M0,0L278,0L276,8L262,12L254,24L240,24L228,36L226,46L214,54L218,78L202,94L200,104L176,132L164,130L144,144L126,148L112,168L56,166L22,172L8,182L0,182Z',
  delhi: 'M278,0L622,0L620,16L640,28L650,46L648,80L638,94L640,102L654,110L648,128L626,142L604,144L592,156L562,162L560,166L550,160L526,164L512,158L494,144L462,154L372,154L354,160L332,176L324,174L302,186L282,204L270,180L270,170L264,166L264,154L254,142L206,128L180,128L218,78L214,54L226,46L228,36L240,24L254,24L262,12L272,12Z',
  bengal: 'M622,0L928,0L928,190L910,184L892,204L870,212L832,250L834,256L818,274L820,282L808,294L786,318L760,304L742,282L726,274L700,280L674,276L656,284L624,282L632,272L630,260L640,254L644,244L614,228L618,220L614,144L642,134L654,110L638,98L648,80L650,46L646,34L620,16Z',
  maratha: 'M490,144L520,162L550,160L554,166L592,156L604,144L614,144L614,174L618,176L618,220L614,228L644,244L640,254L630,260L632,272L624,282L656,284L674,276L700,280L726,274L742,282L760,304L786,316L770,334L772,346L750,376L724,384L698,402L652,452L630,464L612,484L606,490L598,486L584,488L576,478L566,476L558,460L540,464L516,434L482,416L472,406L468,392L432,376L406,382L374,402L362,368L322,354L300,288L278,264L278,214L284,200L302,186L324,174L332,176L354,160L372,154L462,154Z',
  bombay: 'M178,128L206,128L238,136L254,142L264,154L264,166L270,170L276,196L284,204L278,214L278,264L298,284L322,350L322,354L296,352L292,362L270,380L254,406L254,430L264,440L260,478L290,498L298,510L300,526L206,558L200,538L192,538L188,518L172,502L172,474L186,462L178,444L180,434L194,422L204,402L168,368L176,358L138,320L104,330L80,320L0,238L0,182L8,182L22,172L56,166L106,170L118,164L126,148Z',
  hyderabad: 'M300,350L340,358L362,368L374,402L406,382L428,376L456,386L472,396L472,406L482,416L516,434L540,464L558,460L566,476L576,478L584,488L598,486L604,490L578,516L582,526L552,540L538,538L528,548L488,586L456,578L442,564L424,570L386,570L376,566L362,546L348,550L344,558L324,560L324,550L316,546L316,538L300,528L298,510L290,498L262,482L264,440L254,430L258,396Z',
  mysore: 'M298,526L316,538L316,546L324,550L324,560L344,558L348,550L360,546L366,550L366,556L376,564L368,578L366,632L382,638L408,660L396,696L396,730L386,738L382,770L370,798L346,818L346,848L340,864L330,872L340,890L362,904L382,896L392,886L392,876L398,874L398,864L406,858L420,852L430,856L446,852L468,878L456,892L454,902L460,932L454,936L452,918L410,876L364,920L318,872L310,846L310,818L290,790L286,762L248,724L236,726L218,708L218,678L242,656L242,648L226,608L208,586L206,568L192,538L200,538L204,556L210,558L220,550L256,544Z',
  madras: 'M438,564L456,578L486,586L482,600L488,606L490,626L468,646L466,672L490,698L490,706L478,726L458,744L472,758L472,780L476,782L472,798L458,788L420,826L444,852L436,856L420,852L406,858L398,864L392,882L382,896L358,904L340,890L330,872L340,864L346,848L346,818L370,798L376,786L384,764L386,738L396,730L396,696L408,670L408,660L398,650L366,632L368,578L376,566L424,570Z',
}

export const MAP_ALT = 'Map of India showing the eight regions, their orders, towers, empires and the three sea zones'
