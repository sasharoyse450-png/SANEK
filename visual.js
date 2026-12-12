import '@fontsource-variable/manrope'
import {
  Search,
  SquarePen,
  Settings2,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  EllipsisVertical,
  Bookmark,
  Pin,
  PinOff,
  Bell,
  BellOff,
  Mic,
  SendHorizontal,
  Paperclip,
  Smile,
  Reply,
  Forward,
  Copy,
  Trash2,
  Pencil,
  X,
  Check,
  CheckCheck,
  Image,
  File,
  Download,
  Users,
  Globe2,
  LockKeyhole,
  Megaphone,
  UserRound,
  Plus,
  Sun,
  Moon,
  LogOut,
  ShieldBan,
  ThumbsUp,
  ThumbsDown,
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  StopCircle,
  MessageCircle,
  MessagesSquare,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  AtSign,
  Camera,
  Phone,
  Video,
  AudioLines,
  UserPlus,
  Upload,
  Star,
  Orbit,
  Mountain,
  Cloud,
  Heart,
  Music2,
  Rocket,
  Headphones,
  Cat,
  Sparkles,
  Flower2,
  Compass,
  Gamepad2,
  Coffee,
  IceCreamCone,
  Leaf,
  Plane,
  Feather,
  Shell,
  MapPin,
  SmilePlus,
  Send,
  Link,
  RefreshCw,
  Info,
  Ban,
  FileText,
  Calendar,
  Palette,
  MousePointer2,
} from 'lucide'
const icons = {
  Search,
  SquarePen,
  Settings2,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  EllipsisVertical,
  Bookmark,
  Pin,
  PinOff,
  Bell,
  BellOff,
  Mic,
  SendHorizontal,
  Paperclip,
  Smile,
  Reply,
  Forward,
  Copy,
  Trash2,
  Pencil,
  X,
  Check,
  CheckCheck,
  Image,
  File,
  Download,
  Users,
  Globe2,
  LockKeyhole,
  Megaphone,
  UserRound,
  Plus,
  Sun,
  Moon,
  LogOut,
  ShieldBan,
  ThumbsUp,
  ThumbsDown,
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  StopCircle,
  MessageCircle,
  MessagesSquare,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  AtSign,
  Camera,
  Phone,
  Video,
  AudioLines,
  UserPlus,
  Upload,
  Star,
  Orbit,
  Mountain,
  Cloud,
  Heart,
  Music2,
  Rocket,
  Headphones,
  Cat,
  Sparkles,
  Flower2,
  Compass,
  Gamepad2,
  Coffee,
  IceCreamCone,
  Leaf,
  Plane,
  Feather,
  Shell,
  MapPin,
  SmilePlus,
  Send,
  Link,
  RefreshCw,
  Info,
  Ban,
  FileText,
  Calendar,
  Palette,
  MousePointer2,
}
export function icon(key, n = 21) {
  const data = icons[key]
  if (!data) throw Error('Missing icon ' + key)
  return `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${data[2]
    .map(
      ([tag, attr]) =>
        '<' +
        tag +
        ' ' +
        Object.entries(attr)
          .map(([k, v]) => k + '="' + v + '"')
          .join(' ') +
        '/>',
    )
    .join('')}</svg>`
}
export const logo = `<span class="brand"><svg viewBox="0 0 44 44" width="38" height="38" aria-hidden="true"><defs><linearGradient id="lg" x2=".8" y2="1"><stop stop-color="#b493ff"/><stop offset="1" stop-color="#6849ea"/></linearGradient></defs><path fill="url(#lg)" d="M22 1C9 1 1 10 1 21c0 5 1 9 4 12l-2 9 11-2c2 1 5 2 8 2 12 0 21-9 21-21S34 1 22 1Z"/><path stroke="white" fill="none" stroke-width="4.3" stroke-linecap="round" d="M30 12H18a5 5 0 0 0 0 10h8a5 5 0 0 1 0 10H14"/></svg>SANEK</span>`
export function texture() {
  const signs =
    'Orbit MessageCircle Star Music2 Paperclip Cloud Heart Cat Rocket Camera Headphones Sparkles Flower2 Compass Gamepad2 Coffee IceCreamCone Leaf Plane Feather Shell Smile Mountain Moon'.split(
      ' ',
    )
  let tile = ''
  signs.forEach((s, i) => {
    const x = 35 + (i % 6) * 72 + (Math.floor(i / 6) % 2) * 23,
      y = 34 + Math.floor(i / 6) * 72
    tile += `<g transform="translate(${x} ${y}) rotate(${((i * 53) % 65) - 32})"><g transform="translate(-13 -13)">${icon(s, 21 + ((i * 7) % 11))}</g><path stroke="currentColor" stroke-width="1.5" d="M30 22v8m-4-4h8"/><circle cx="-19" cy="31" r="1.5" fill="currentColor"/></g>`
  })
  const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="288" color="#9187c3">${tile}</svg>`
  document.documentElement.style.setProperty(
    '--pattern',
    'url("data:image/svg+xml,' + encodeURIComponent(bg) + '")',
  )
}
// Original vector nightscape. Deterministic stars, ripples and pine silhouettes.
export function night() {
  let seed = 23
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const draw = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('')
  const stars = draw(
    145,
    () =>
      `<circle cx="${rand() * 600}" cy="${rand() * 380}" r="${0.4 + rand() * 1.3}" fill="white" opacity="${0.25 + rand() * 0.65}"/>`,
  )
  const trees = (x, y, n, h, dir) =>
    draw(n, (i) => {
      const s = (0.2 + rand() * 0.95) * h * (1 - (i / n) * 0.87)
      return `<use href="#pine" transform="translate(${x + dir * i * 6} ${y + i * 1.25}) scale(${s / 90})"/>`
    })
  const water = draw(
    106,
    (i) =>
      `<path d="M${280 + (rand() - 0.5) * (i * 3 + 100)} ${445 + i * 1.5}h${rand() * 48 + 7}" stroke="#ffdbcf" opacity="${rand() * 0.48}" stroke-width="1.6"/>`,
  )
  return `<svg class="art" viewBox="0 0 600 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
 <defs>
 <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#161737"/><stop offset=".34" stop-color="#5343a3"/><stop offset=".55" stop-color="#b374cc"/><stop offset=".68" stop-color="#ffc0a5"/><stop offset="1" stop-color="#33256b"/></linearGradient>
 <linearGradient id="lake" x2="0" y2="1"><stop stop-color="#f8a6c0"/><stop offset=".45" stop-color="#8d67cd"/><stop offset="1" stop-color="#302360"/></linearGradient>
 <radialGradient id="glow"><stop stop-color="#ffe2c8" stop-opacity=".85"/><stop offset="1" stop-color="#ffe2c8" stop-opacity="0"/></radialGradient>
 <path id="pine" d="M-2 0v-13h-19l11-19h-7l10-17h-6l9-19h-4L0-95 8-68H4l9 19H7l10 17h-7l11 19H2V0Z"/>
 </defs>
 <rect width="600" height="700" fill="url(#sky)"/>${stars}
 <circle cx="317" cy="312" r="184" fill="url(#glow)"/><circle cx="317" cy="312" r="63" fill="#ffefdb"/>
 <path fill="#bb83c9" d="M0 400L133 270 186 325 229 309 291 371 332 352 369 360 446 285 600 390V500H0Z"/>
 <path fill="#ffe1f5" opacity=".54" d="M83 319L133 270 186 325 151 304 147 312 131 293 116 307 113 301Z M399 330L446 285 487 313 460 304 447 298 430 316 435 305Z"/>
 <path fill="#8662b3" d="M0 303L62 286 89 307 100 302 133 343 174 351 215 389 253 396 302 426 411 342 435 357 537 244 600 311V453H0Z"/>
 <path fill="#5c499a" d="M0 266L38 298 60 290 173 398 229 411 286 440 380 405 420 393 485 352 531 340 600 300V480H0Z"/>
 <rect y="441" width="600" height="259" fill="url(#lake)"/>${water}
 <g fill="#382f71">${trees(600, 411, 39, 90, -1)}${trees(0, 421, 31, 96, 1)}<path d="M0 365L120 424 245 463 0 489ZM600 348L486 422 335 462 600 479Z"/></g>
 <g fill="#232050">${trees(0, 459, 35, 155, 1)}${trees(600, 484, 22, 157, -1)}<path d="M0 422L104 468 213 497 270 505 0 547ZM600 441L462 497 401 516 600 542Z"/></g>
 <g fill="#14142f">${trees(0, 576, 31, 215, 1)}${trees(600, 580, 34, 205, -1)}<path d="M0 493L142 588 218 608 308 630 434 593 600 498V700H0Z"/></g>
 <g class="flight"><path d="M46 264Q154 127 352 161" stroke="#dedaff" stroke-width="2" fill="none" stroke-dasharray="6 10" opacity=".65"/>
 <g transform="translate(344 156) rotate(-17)"><path fill="#fff" d="M-18-18L94-38 28 40 19 6Z"/><path fill="#bbb2ff" d="M19 6L94-38 8 17 2 34Z"/><path fill="#8a7ae2" d="M2 34L19 6 22 18Z"/></g></g></svg>`
}

