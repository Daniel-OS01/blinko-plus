/** Which physical sides still hold hidden content. In RTL scrollLeft runs from 0 down to -max. */
export function scrollArrows(scrollLeft: number, max: number, rtl: boolean) {
  const fromLeftEdge = rtl ? max + scrollLeft : scrollLeft;
  return { left: fromLeftEdge > (rtl ? 10 : 0), right: fromLeftEdge < max - (rtl ? 0.5 : 10) };
}
