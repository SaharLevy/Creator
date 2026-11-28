import { createBrowserRouter, Navigate } from "react-router";
import { paths } from "../common/paths";
import { CharactersPage } from "../pages/characters/CharactersPage";
import { HomePage } from "../pages/home/HomePage";
import { LoginPage } from "../pages/login/LoginPage";
import { MyVideosPage } from "../pages/myVideos/MyVideosPage";
import { NewCharacterPage } from "../pages/newCharacter/NewCharacterPage";
import { RegisterPage } from "../pages/register/RegisterPage";
import { TemplatePage } from "../pages/template/TemplatePage";
import { VideoPage } from "../pages/video/VideoPage";
import { RequireAuth, RequireGuest } from "./authGuards";

/** Every route in one place. Signed-in pages go under `RequireAuth`, guest-only ones under `RequireGuest`. */
export const router = createBrowserRouter([
  {
    element: <RequireGuest />,
    children: [
      { path: paths.login, element: <LoginPage /> },
      { path: paths.register, element: <RegisterPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      { path: paths.home, element: <HomePage /> },
      { path: paths.characters, element: <CharactersPage /> },
      { path: paths.newCharacter, element: <NewCharacterPage /> },
      { path: paths.template, element: <TemplatePage /> },
      { path: paths.myVideos, element: <MyVideosPage /> },
      { path: paths.video, element: <VideoPage /> },
    ],
  },
  { path: "*", element: <Navigate to={paths.home} replace /> },
]);
