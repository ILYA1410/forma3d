import { exampleScene, primitives, record } from './model.js'

const quarter = Math.PI / 2
const box = (name, position, dims, color, options) => shape('cube', name, position, dims, color, options)
const round = (name, position, dims, color, options) => shape('cylinder', name, position, dims, color, options)
const ball = (name, position, dims, color, options) => shape('sphere', name, position, dims, color, options)
const group = (name, position, children) => record('group', name, { position, children })
const surface = (pattern, finish = 'matte', repeat = 1) => ({ surface: { pattern, finish, repeat } })

function shape(kind, name, position, dims, color, options = {}) {
  const geo = primitives[kind].geometry
  if (!geo.boundingBox) geo.computeBoundingBox()
  const { min, max } = geo.boundingBox
  const scale = dims.map((size, index) => size / (max.getComponent(index) - min.getComponent(index)))
  return record(kind, name, { position, scale, color, ...options })
}

const cabin = () => [
  box('Основание', [0,.025,0], [.57,.05,.49], '#718a71', surface('stone')),
  box('Стены', [0,.18,0], [.43,.27,.36], '#daa472', surface('wood')),
  box('Скат слева', [-.113,.36,0], [.32,.045,.43], '#a35c53', { rotation:[0,0,.45], ...surface('tiles') }),
  box('Скат справа', [.113,.36,0], [.32,.045,.43], '#a35c53', { rotation:[0,0,-.45], ...surface('tiles') }),
  box('Дверь', [-.09,.145,.189], [.093,.19,.027], '#705744', surface('wood')),
  box('Окно', [.085,.208,.189], [.096,.09,.026], '#8cc6df', surface('plain','glossy')),
  box('Переплёт', [.085,.208,.207], [.012,.095,.016], '#e6d6ba'),
  box('Труба', [-.11,.433,-.095], [.052,.16,.057], '#94594c', surface('stone')),
]

const rocket = () => [
  round('Стартовая площадка',[0,.018,0],[.463,.036,.463],'#7b899e',surface('tiles')),
  shape('capsule','Белый корпус',[0,.263,0],[.186,.357,.186],'#e6eae8',surface('plain','satin')),
  shape('cone','Нос',[0,.487,0],[.184,.151,.184],'#eb765b',surface('plain','glossy')),
  round('Сопло',[0,.064,0],[.121,.075,.121],'#677586',surface('plain','metal')),
  round('Иллюминатор',[0,.32,.091],[.082,.028,.082],'#6ab1ec',{ rotation:[quarter,0,0], ...surface('plain','glossy') }),
  ...Array.from({ length: 3 }, (_, i) => group('Опора '+(i+1),[0,0,0],[
    record('group','Крыло', { rotation:[0,i * Math.PI * 2 / 3,0], children:[
      shape('wedge','Плавник',[.082,.113,0],[.123,.15,.047],'#eb765b',{ rotation:[0,0,Math.PI] }),
    ] }),
  ])),
]

const bench = () => {
  const wood = surface('wood','satin')
  return [
    ...Array.from({length:3},(_,i)=>box('Доска сиденья '+(i+1),[0,.195,(i-1)*.075],[.68,.034,.061],'#bb8a59',wood)),
    ...Array.from({length:2},(_,i)=>box('Доска спинки '+(i+1),[0,.294+i*.066,-.106],[.68,.051,.03],'#bb8a59',wood)),
    ...[-.248,.248].map((x,i)=>group('Опора '+(i+1),[x,0,0],[
      box('Передняя ножка',[0,.093,.084],[.032,.186,.038],'#859298',surface('plain','metal')),
      box('Задняя стойка',[0,.197,-.11],[.032,.394,.038],'#859298',surface('plain','metal')),
      box('Перекладина',[0,.161,-.02],[.043,.032,.256],'#859298',surface('plain','metal')),
    ])),
  ]
}

const lighthouse = () => [
  round('Каменный остров',[0,.024,0],[.47,.048,.43],'#8b9d9e',surface('stone')),
  ...Array.from({length:5},(_,i)=>round('Ярус '+(i+1),[0,.096+i*.092,0],[.208-i*.014,.096,.208-i*.014],i%2?'#d25e52':'#eae0c8')),
  round('Балкон',[0,.526,0],[.235,.034,.235],'#4e646d'),
  round('Фонарь',[0,.583,0],[.159,.095,.159],'#ffd679',surface('plain','glossy')),
  shape('cone','Крыша',[0,.671,0],[.198,.094,.198],'#496a73',surface('plain','satin')),
  ball('Флюгер',[0,.729,0],[.028,.036,.028],'#ecb56d',surface('plain','metal')),
]

const train = () => [
  box('Рама',[0,.134,0],[.59,.052,.265],'#4b5969'),
  round('Котёл',[.055,.251,0],[.19,.37,.19],'#5b9c93',{ rotation:[0,0,quarter],...surface('plain','satin') }),
  box('Кабина',[-.182,.254,0],[.157,.224,.221],'#5b9c93'),
  box('Крыша',[-.182,.375,0],[.184,.032,.254],'#dad2a7'),
  box('Окошко',[-.182,.286,.117],[.071,.073,.021],'#a2d4eb',surface('plain','glossy')),
  round('Труба',[.159,.378,0],[.071,.098,.071],'#374554'),
  round('Огонёк',[.251,.267,0],[.052,.031,.052],'#f9cd77',{rotation:[0,0,quarter]}),
  ...[-.208,0,.208].map((x,i)=>group('Колёсная пара '+(i+1),[x,0,0],
    [-.145,.145].map((z,j)=>round('Колесо '+(j+1),[0,.076,z],[.151,.048,.151],'#bd6856',{rotation:[quarter,0,0]})))),
]

const bridge = () => [
  box('Настил',[0,.155,0],[.74,.047,.245],'#d0a875',surface('wood','matte',2)),
  ...[-.267,.267].map((x,i)=>group('Устои '+(i+1),[x,0,0],[
    box('Каменная опора',[0,.059,0],[.097,.118,.342],'#969ca0',surface('stone')),
    box('Оголовок',[0,.118,0],[.126,.032,.36],'#aab3af',surface('stone')),
  ])),
  ...[-.121,.121].map((z,i)=>group('Перила '+(i+1),[0,0,z],[
    box('Поручень',[0,.27,0],[.74,.028,.027],'#6e828b',surface('plain','metal')),
    ...[-.34,-.17,0,.17,.34].map((x,j)=>box('Стойка '+(j+1),[x,.216,0],[.024,.11,.026],'#819399')),
  ])),
]

const cactus = () => [
  round('Горшок',[0,.069,0],[.259,.138,.259],'#c17864',surface('stone','matte')),
  round('Бортик',[0,.142,0],[.281,.037,.281],'#d49070',surface('plain','satin')),
  round('Земля',[0,.163,0],[.234,.018,.234],'#7d5e4e',surface('stone')),
  shape('capsule','Ствол',[0,.303,0],[.089,.297,.089],'#80ac75',surface('stripes','matte')),
  shape('capsule','Веточка слева',[-.062,.282,0],[.067,.174,.067],'#91bb78',{ rotation:[0,0,.59], ...surface('stripes') }),
  shape('capsule','Веточка справа',[.062,.343,.011],[.069,.181,.069],'#8fb879',{ rotation:[0,0,-.55], ...surface('stripes') }),
  shape('star','Цветок',[0,.453,.029],[.071,.071,.034],'#ed9eae'),
]

const robot = () => [
  shape('rounded','Корпус',[0,.219,0],[.217,.204,.132],'#7c9dbf',surface('tiles','satin')),
  shape('rounded','Голова',[0,.4,0],[.188,.137,.144],'#97bec9',surface('plain','satin')),
  box('Экран',[0,.405,.079],[.137,.065,.024],'#374d66',surface('plain','glossy')),
  ...[-.04,.04].map((x,i)=>ball('Глаз '+(i+1),[x,.412,.096],[.031,.028,.014],'#c3f3bc')),
  ...[-1,1].map((side,i)=>group('Конечности '+(i+1),[0,0,0],[
    shape('capsule','Рука',[side*.154,.239,0],[.053,.169,.061],'#e1af85',{rotation:[0,0,side*.39]}),
    box('Нога',[side*.053,.081,0],[.052,.105,.059],'#7189a6'),
    shape('rounded','Ботинок',[side*.053,.035,.024],[.072,.067,.103],'#566e8e'),
  ])),
  round('Антенна',[0,.491,0],[.018,.06,.018],'#8595a5',surface('plain','metal')),
  ball('Сигнал',[0,.527,0],[.047,.04,.047],'#e9a560',surface('plain','glossy')),
]

const chess = () => [
  box('Доска',[0,.018,0],[.42,.036,.42],'#a67d60',surface('wood')),
  ...Array.from({length:4},(_,z)=>group('Ряд '+(z+1),[0,0,0],
    Array.from({length:4},(_,x)=>box('Клетка '+(x+1),[(x-1.5)*.1,.044,(z-1.5)*.1],
      [.1,.016,.1],(x+z)%2?'#655e61':'#e0caaa',surface('wood','satin'))))),
  ...[[-.15,-.15,'#eee0b9'],[.05,.05,'#6e757e'],[.15,-.05,'#6e757e']].map(([x,z,color],i)=>group('Пешка '+(i+1),[x,.052,z],[
    round('Основание',[0,.011,0],[.07,.022,.07],color),
    shape('cone','Корпус',[0,.039,0],[.047,.056,.047],color),
    ball('Головка',[0,.079,0],[.041,.041,.041],color,surface('plain','satin')),
  ])),
]

export const examples = [
  { key:'rover', title:'Учебный марсоход', tip:'Изучите группы колёс и камеры.', build:exampleScene },
  { key:'rocket', title:'Ракета', tip:'Повторите опору вокруг корпуса.', build:rocket },
  { key:'cabin', title:'Домик', tip:'Поверните скаты и попробуйте дерево.', build:cabin },
  { key:'bench', title:'Парковая скамейка', tip:'Выровняйте доски и подберите покрытие.', build:bench },
  { key:'lighthouse', title:'Маяк', tip:'Соберите башню из цветных ярусов.', build:lighthouse },
  { key:'train', title:'Паровоз', tip:'Сравните повторяющиеся колёсные пары.', build:train },
  { key:'bridge', title:'Мост', tip:'Расположите стойки с одинаковым шагом.', build:bridge },
  { key:'cactus', title:'Кактус', tip:'Сочетайте капсулы, полосы и другие формы.', build:cactus },
  { key:'robot', title:'Робот-помощник', tip:'Подберите разные покрытия для корпуса.', build:robot },
  { key:'chess', title:'Шахматный уголок', tip:'Посмотрите, как устроены ряды клеток.', build:chess },
]

export function createExample(example) {
  const result = example.build()
  return Array.isArray(result) ? { title: example.title, nodes: result } : result
}
