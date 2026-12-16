import type { ReactNode } from "react";
import { Tx } from "./tx";

/** Başlık gibi alanlar: dize ise seçili dile çevirir, öğe ise dokunmaz. Sunucu ve istemci bileşenlerinde kullanılabilir. */
export function tx(node: ReactNode): ReactNode {
  return typeof node === "string" ? <Tx>{node}</Tx> : node;
}
