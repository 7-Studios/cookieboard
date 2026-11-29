import useSWR from "swr";
import {
  BUNDLED_PIECE_PACKS,
  buildPieceCss,
  FALLBACK_PIECE_SET,
  isPackPieceSet,
} from "@/utils/packs/pieces";
import { listUserPacks, loadUserPieceCss } from "@/utils/packs/user";

export const USER_PIECE_PACKS_KEY = "user-piece-packs";

export function useUserPiecePacks() {
  return useSWR(USER_PIECE_PACKS_KEY, () => listUserPacks("pieces").catch(() => []));
}

/** Piece images for the board: built-in CSS file, bundled pack or user pack. */
export function PieceSetStyle({ pieceSet, is3d }: { pieceSet: string; is3d: boolean }) {
  const { data: userPacks } = useUserPiecePacks();
  const userPack =
    !is3d && pieceSet.startsWith("user:") ? userPacks?.find((p) => p.id === pieceSet) : undefined;
  const { data: userCss } = useSWR(
    userPack ? ["user-piece-css", userPack.id, userPack.files.join("|")] : null,
    () => loadUserPieceCss(userPack!),
  );

  if (is3d || !isPackPieceSet(pieceSet)) {
    return null;
  }
  if (pieceSet.startsWith("pack:")) {
    const pack = BUNDLED_PIECE_PACKS.find((p) => p.id === pieceSet && p.complete);
    if (pack) return <style data-piece-set={pieceSet}>{buildPieceCss(pack.urls)}</style>;
  }
  if (userCss) return <style data-piece-set={pieceSet}>{userCss}</style>;
  // Pack missing or still loading: show the fallback set meanwhile.
  return <link rel="stylesheet" href={`/pieces/${FALLBACK_PIECE_SET}.css`} />;
}
