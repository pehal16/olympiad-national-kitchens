import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const ChefSlot = createContext<{
  host: HTMLDivElement | null;
  request: string;
}>({ host: null, request: "" });

export function ChefTools({ children }: { children: ReactNode }) {
  const { host } = useContext(ChefSlot);
  return host ? createPortal(children, host) : null;
}
