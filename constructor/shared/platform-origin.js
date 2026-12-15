// Only rewrite the two known HTTPS origins. Keep local ports and LAN addresses intact.
export const cabinetHost = "xn--j1aaidckcejcj.xn--b1amqadnhd.xn--p1ai";
export function readableOrigin(origin) {
  if (origin === "https://" + cabinetHost) return "https://конструктор.постовит.рф";
  if (origin === "https://xn--80aaloaqinm.xn--b1amqadnhd.xn--p1ai")
    return "https://олимпиада.постовит.рф";
  return origin;
}
