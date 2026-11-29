import {
  Badge,
  Box,
  Button,
  Combobox,
  Flex,
  Group,
  Input,
  InputBase,
  ScrollArea,
  Stack,
  Text,
  useCombobox,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconFolderOpen, IconRefresh } from "@tabler/icons-react";
import { mutate } from "swr";
import { USER_PIECE_PACKS_KEY, useUserPiecePacks } from "@/components/common/PieceSetStyle";
import { BUNDLED_PIECE_PACKS, defaultPieceSet, parsePiecePack } from "@/utils/packs/pieces";
import { clearUserPackCache, openUserPackFolder } from "@/utils/packs/user";
import { useAtom } from "jotai";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { is3dAtom, pieceSetAtom } from "@/state/atoms";
import PieceComponent from "../common/Piece";

type Item = {
  label: string;
  value: string;
  /** Missing piece files for incomplete packs. */
  missing?: number;
};

const pieceSets2d: Item[] = [
  { label: "Alpha", value: "alpha" },
  { label: "Anarcandy", value: "anarcandy" },
  { label: "California", value: "california" },
  { label: "Cardinal", value: "cardinal" },
  { label: "Cburnett", value: "cburnett" },
  { label: "Chess7", value: "chess7" },
  { label: "Chessnut", value: "chessnut" },
  { label: "Companion", value: "companion" },
  { label: "Disguised", value: "disguised" },
  { label: "Dubrovny", value: "dubrovny" },
  { label: "Fantasy", value: "fantasy" },
  { label: "Fresca", value: "fresca" },
  { label: "Gioco", value: "gioco" },
  { label: "Governor", value: "governor" },
  { label: "Horsey", value: "horsey" },
  { label: "ICpieces", value: "icpieces" },
  { label: "Kiwen Suwi", value: "kiwen-suwi" },
  { label: "Kosal", value: "kosal" },
  { label: "Leipzig", value: "leipzig" },
  { label: "Letter", value: "letter" },
  { label: "Libra", value: "libra" },
  { label: "Maestro", value: "maestro" },
  { label: "Merida", value: "merida" },
  { label: "Pirouetti", value: "pirouetti" },
  { label: "Pixel", value: "pixel" },
  { label: "Reillycraig", value: "reillycraig" },
  { label: "Riohacha", value: "riohacha" },
  { label: "Shapes", value: "shapes" },
  { label: "Spatial", value: "spatial" },
  { label: "Staunty", value: "staunty" },
  { label: "Tatiana", value: "tatiana" },
];

const pieceSets3d = [
  { label: "Basic", value: "Basic" },
  { label: "CubesAndPi", value: "CubesAndPi" },
  { label: "Experimental", value: "Experimental" },
  { label: "Glass", value: "Glass" },
  { label: "Metal", value: "Metal" },
  { label: "ModernJade", value: "ModernJade" },
  { label: "ModernWood", value: "ModernWood" },
  { label: "RedVBlue", value: "RedVBlue" },
  { label: "Staunton", value: "Staunton" },
  { label: "Trimmed", value: "Trimmed" },
  { label: "Wood", value: "Wood" },
];

function DisplayPieces() {
  const pieces = ["rook", "knight", "bishop", "queen", "king", "pawn"] as const;
  return (
    <Flex gap="xs">
      {pieces.map((role, index) => (
        <Box key={index} h="2.5rem" w="2.5rem">
          <PieceComponent piece={{ color: index % 2 === 0 ? "white" : "black", role }} />
        </Box>
      ))}
    </Flex>
  );
}

export default function PiecesSelect() {
  const { t } = useTranslation();
  const combobox = useCombobox({
    onDropdownClose: () => combobox.resetSelectedOption(),
  });

  const [pieceSet, setPieceSet] = useAtom(pieceSetAtom);
  const [is3d] = useAtom(is3dAtom);
  const { data: userPacks } = useUserPiecePacks();

  const bundled: Item[] = BUNDLED_PIECE_PACKS.map((p) => ({
    label: p.name,
    value: p.id,
    missing: 12 - Object.keys(p.urls).length,
  }));
  const user: Item[] = (userPacks ?? []).map((p) => ({
    label: p.name,
    value: p.id,
    missing: parsePiecePack(p.files).missing.length,
  }));

  const groups: { label: string; items: Item[] }[] = is3d
    ? [{ label: "3D", items: pieceSets3d }]
    : [
        { label: t("Settings.Appearance.PiecePacks.Bundled"), items: bundled },
        { label: t("Settings.Appearance.PiecePacks.User"), items: user },
        { label: t("Settings.Appearance.PiecePacks.Classic"), items: pieceSets2d },
      ].filter((g) => g.items.length > 0);
  const all = groups.flatMap((g) => g.items);

  const renderItem = (item: Item) => (
    <Combobox.Option
      value={item.value}
      key={item.value}
      disabled={!!item.missing}
      onMouseOver={() => !item.missing && setPieceSet(item.value)}
    >
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text fz="sm" fw={500}>
          {item.label}
        </Text>
        {!!item.missing && (
          <Badge size="xs" variant="light" color="gray">
            {t("Settings.Appearance.PiecePacks.Missing", { count: item.missing })}
          </Badge>
        )}
      </Group>
    </Combobox.Option>
  );

  const selected = all.find((p) => p.value === pieceSet);

  // Reset to default when switching modes or when a pack disappeared
  useEffect(() => {
    if (pieceSet.startsWith("user:") && userPacks === undefined) return;
    if (!selected && pieceSet) {
      setPieceSet(is3d ? pieceSets3d[0].value : defaultPieceSet());
    }
  }, [is3d, selected, pieceSet, setPieceSet, userPacks]);

  const reload = () => {
    clearUserPackCache();
    mutate(USER_PIECE_PACKS_KEY);
  };

  return (
    <Stack gap="xs">
      <Flex justify="space-between" align="center" gap="md">
        <DisplayPieces />
        <Combobox
          store={combobox}
          withinPortal={false}
          onOptionSubmit={(val) => {
            setPieceSet(val);
            combobox.closeDropdown();
          }}
        >
          <Combobox.Target>
            <InputBase
              component="button"
              type="button"
              pointer
              onClick={() => combobox.toggleDropdown()}
              multiline
              w="12rem"
            >
              {selected ? (
                <Text fz="sm" fw={500}>
                  {selected.label}
                </Text>
              ) : (
                <Input.Placeholder>{t("Common.PickValue")}</Input.Placeholder>
              )}
            </InputBase>
          </Combobox.Target>

          <Combobox.Dropdown>
            <Combobox.Options>
              <ScrollArea.Autosize mah={260} type="always" scrollbars="y">
                {groups.map((g) => (
                  <Combobox.Group label={g.label} key={g.label}>
                    {g.items.map(renderItem)}
                  </Combobox.Group>
                ))}
              </ScrollArea.Autosize>
            </Combobox.Options>
          </Combobox.Dropdown>
        </Combobox>
      </Flex>
      {!is3d && (
        <Group gap="xs" justify="flex-end">
          <Button
            size="compact-sm"
            variant="default"
            leftSection={<IconFolderOpen size="0.9rem" />}
            onClick={() =>
              openUserPackFolder("pieces").catch((e) =>
                notifications.show({ title: t("Common.Error"), message: String(e), color: "red" }),
              )
            }
          >
            {t("Settings.Appearance.PiecePacks.OpenFolder")}
          </Button>
          <Button
            size="compact-sm"
            variant="default"
            leftSection={<IconRefresh size="0.9rem" />}
            onClick={reload}
          >
            {t("Settings.Appearance.PiecePacks.Reload")}
          </Button>
        </Group>
      )}
    </Stack>
  );
}
