/** 다시 해도 결과가 같은 오류. 사용자가 거절했거나, 디스크가 부족하거나, 권한이 없을 때라 예약이 자동으로 다시 하지 않는다. */
export class StopError extends Error {}
