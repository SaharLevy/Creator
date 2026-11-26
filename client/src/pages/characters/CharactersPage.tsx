import { Alert, Button, CircularProgress, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useCharacters } from "../../api/characters";
import { AppHeader } from "../../common/AppHeader/AppHeader";
import { errorKey } from "../../common/errorKey";
import { paths } from "../../common/paths";
import { Grid, Intro, Main, NewTile, Notice, Title } from "./CharactersPage.style";
import { CharacterCard } from "./components/CharacterCard/CharacterCard";
import { NoCharacters } from "./components/NoCharacters/NoCharacters";

/**
 * The signed-in user's characters, newest first, with a tile to add one.
 * Having none is a normal state with its own explainer, not an error. The
 * list polls while a sheet is being made (`useCharacters`).
 */
export function CharactersPage() {
  const { t } = useTranslation();
  const characters = useCharacters();
  const list = characters.data ?? [];

  return (
    <>
      <AppHeader />
      <Main>
        <Intro>
          <div>
            <Title variant="h1">{t("characters.title")}</Title>
            {list.length > 0 && (
              <Typography color="text.secondary">{t("characters.intro")}</Typography>
            )}
          </div>
          {list.length > 0 && (
            <Button component={Link} to={paths.newCharacter} variant="contained" size="large">
              {t("characters.new")}
            </Button>
          )}
        </Intro>
        {characters.isPending && (
          <Notice>
            <CircularProgress />
          </Notice>
        )}
        {characters.error && (
          <Notice>
            <Alert severity="error">{t(errorKey(characters.error))}</Alert>
          </Notice>
        )}
        {characters.data?.length === 0 && <NoCharacters />}
        {list.length > 0 && (
          <Grid>
            {list.map((character) => (
              <CharacterCard key={character._id} character={character} />
            ))}
            <NewTile to={paths.newCharacter}>
              <Typography sx={{ fontWeight: 600 }}>{t("characters.new")}</Typography>
              <Typography variant="body2" color="text.secondary">
                {t("characters.newHint")}
              </Typography>
            </NewTile>
          </Grid>
        )}
      </Main>
    </>
  );
}
