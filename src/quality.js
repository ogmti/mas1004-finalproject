// 화질 단계(4-4단계). 휴대폰(손가락으로 누르는 화면)은 가볍게 그린다.
// 주소에 ?quality=low 또는 ?quality=high를 붙이면 강제로 정할 수 있다(시험용).
const asked = new URLSearchParams(location.search).get('quality');
export const LOW = asked ? asked === 'low' : matchMedia('(pointer: coarse)').matches;
