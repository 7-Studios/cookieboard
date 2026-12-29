import { Button, UnstyledButton } from "@mantine/core";
import {
  IconBarbell,
  IconFileImport,
  IconFlame,
  IconPlayerPlay,
  IconTargetArrow,
} from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DatabaseViewer } from "@/components/home/DatabaseViewer";
import { activeTabAtom, sessionsAtom, tabsAtom } from "@/state/atoms";
import { warmedUpToday, warmupHistoryAtom } from "@/utils/accounts/warmup";
import { createTab, type Tab } from "@/utils/tabs";
import { MiniBoard } from "../databases/gameCard/GameParts";
import { IconBoard } from "../icons/IconBoard";
import CreateRepertoireModal from "./CreateRepertoireModal";
import ImportModal from "./ImportModal";
import classes from "./NewTabHome.module.css";

/** Decoration of the Play card: the Scotch Game after 4. Nxd4. */
const SCOTCH = "r1bqkbnr/pppp1ppp/2n5/8/3NP3/8/PPP2PPP/RNBQKB1R";

/** Home: starts games, boards and training in their own tabs, with the player's games below. */
export default function NewTabHome() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // The warm-up is made from the player's own games.
  const hasAccount = useAtomValue(sessionsAtom).length > 0;
  const warm = warmedUpToday(useAtomValue(warmupHistoryAtom));

  const [openModal, setOpenModal] = useState(false);
  const [openRepertoireModal, setOpenRepertoireModal] = useState(false);
  const [tabs, setTabs] = useAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);

  const openTab = (type: Tab["type"], name: string) =>
    void createTab({ tab: { type, name }, setTabs, setActiveTab });

  const openTrain = () => {
    // One Train tab: go to the open one instead of starting another.
    const open = tabs.find((tab) => tab.type === "train");
    if (open) setActiveTab(open.value);
    else openTab("train", t("Train.TabName"));
  };

  const tiles = [
    {
      icon: <IconBoard size={24} stroke={1.8} />,
      title: t("Home.Card.AnalysisBoard.Title"),
      description: t("Home.Card.AnalysisBoard.Desc"),
      onClick: () => openTab("analysis", t("Home.Card.AnalysisBoard.Title")),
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
            <p>{hasAccount && !warm ? t("Warmup.Home.Cold") : t("Home.Card.PlayChess.Desc")}</p>
            <div className={classes.actions}>
              {hasAccount && (
                <Button
                  size="md"
                  variant={warm ? "default" : "filled"}
                  leftSection={<IconFlame size={18} />}
                  onClick={() => void navigate({ to: "/warmup" })}
                >
                  {warm ? t("Warmup.Home.Again") : t("Warmup.Home.Start")}
                </Button>
              )}
              <Button
                size="md"
                variant={hasAccount && !warm ? "default" : "filled"}
                leftSection={<IconPlayerPlay size={18} />}
                onClick={() => openTab("play", t("Home.NewGame"))}
              >
                {t("Home.NewGame")}
              </Button>
            </div>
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
