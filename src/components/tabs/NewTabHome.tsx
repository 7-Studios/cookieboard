import { Button, UnstyledButton } from "@mantine/core";
import { IconBarbell, IconFileImport, IconPlayerPlay, IconTargetArrow } from "@tabler/icons-react";
import { useAtom, useSetAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DatabaseViewer } from "@/components/home/DatabaseViewer";
import { activeTabAtom, tabsAtom } from "@/state/atoms";
import type { Tab } from "@/utils/tabs";
import { MiniBoard } from "../databases/gameCard/GameParts";
import { IconBoard } from "../icons/IconBoard";
import CreateRepertoireModal from "./CreateRepertoireModal";
import ImportModal from "./ImportModal";
import classes from "./NewTabHome.module.css";

/** Decoration of the Play card: the Scotch Game after 4. Nxd4. */
const SCOTCH = "r1bqkbnr/pppp1ppp/2n5/8/3NP3/8/PPP2PPP/RNBQKB1R";

export default function NewTabHome({ id }: { id: string }) {
  const { t } = useTranslation();

  const [openModal, setOpenModal] = useState(false);
  const [openRepertoireModal, setOpenRepertoireModal] = useState(false);
  const [tabs, setTabs] = useAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);

  /** Turns this tab into the chosen one. */
  const become = (type: Tab["type"], name: string) =>
    setTabs((prev) => prev.map((tab) => (tab.value === id ? { ...tab, type, name } : tab)));

  const openTrain = () => {
    // One Train tab: go to the open one instead of turning this tab into another.
    const open = tabs.find((tab) => tab.type === "train" && tab.value !== id);
    if (open) setActiveTab(open.value);
    else become("train", t("Train.TabName"));
  };

  const tiles = [
    {
      icon: <IconBoard size={24} stroke={1.8} />,
      title: t("Home.Card.AnalysisBoard.Title"),
      description: t("Home.Card.AnalysisBoard.Desc"),
      onClick: () => become("analysis", t("Home.Card.AnalysisBoard.Title")),
    },
    {
      icon: <IconBarbell size={24} stroke={1.8} />,
      title: t("Home.Card.Train.Title"),
      description: t("Home.Card.Train.Desc"),
      onClick: openTrain,
    },
    {
      icon: <IconFileImport size={24} stroke={1.8} />,
      title: t("Home.Card.ImportGame.Title"),
      description: t("Home.Card.ImportGame.Desc"),
      onClick: () => setOpenModal(true),
    },
    {
      icon: <IconTargetArrow size={24} stroke={1.8} />,
      title: t("Home.Card.NewRepertoire.Title"),
      description: t("Home.Card.NewRepertoire.Desc"),
      onClick: () => setOpenRepertoireModal(true),
    },
  ];

  return (
    <>
      <ImportModal
        openModal={openModal}
        setOpenModal={setOpenModal}
        setTabs={setTabs}
        setActiveTab={setActiveTab}
      />
      <CreateRepertoireModal opened={openRepertoireModal} setOpened={setOpenRepertoireModal} />
      <div className={classes.home}>
        <div className={classes.start}>
          <section className={classes.play}>
            <h2>{t("Home.Card.PlayChess.Title")}</h2>
            <p>{t("Home.Card.PlayChess.Desc")}</p>
            <Button
              size="md"
              leftSection={<IconPlayerPlay size={18} />}
              onClick={() => become("play", t("Home.NewGame"))}
            >
              {t("Home.NewGame")}
            </Button>
            <div className={classes.board} aria-hidden="true">
              <MiniBoard fen={SCOTCH} size={240} />
            </div>
          </section>
          <div className={classes.tiles}>
            {tiles.map((tile) => (
              <UnstyledButton key={tile.title} className={classes.tile} onClick={tile.onClick}>
                <span className={classes.chip}>{tile.icon}</span>
                <span className={classes.text}>
                  <span className={classes.title}>{tile.title}</span>
                  <span className={classes.description}>{tile.description}</span>
                </span>
              </UnstyledButton>
            ))}
          </div>
        </div>

        <DatabaseViewer />
      </div>
    </>
  );
}
