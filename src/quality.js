// 화질 단계(4-4단계). 휴대폰(손가락으로 누르는 화면)은 가볍게 그린다.
// 설정 창(5단계)에서 고른 값이 있으면 그것을 따른다. 주소에 ?quality=low 또는 ?quality=high를 붙이면 그것이 먼저다(시험용).
import { loadSettings } from './settings.js';

const asked = new URLSearchParams(location.search).get('quality') ?? loadSettings().quality;
export const LOW = asked === 'low' ? true : asked === 'high' ? false : matchMedia('(pointer: coarse)').matches;
