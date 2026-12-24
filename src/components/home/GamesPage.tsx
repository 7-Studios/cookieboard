import { ScrollArea } from "@mantine/core";
import { DatabaseViewer } from "./DatabaseViewer";

/** The player's games, ready to open for review. Databases are managed on their own page. */
export default function GamesPage() {
  return (
    <ScrollArea h="100%">
      <DatabaseViewer />
    </ScrollArea>
  );
}
