<div align="center">

<img src="launcher/icon.png" width="112" alt="Icône d'APL Launcher">

# APL Launcher

**Un écran d'accueil façon Apple TV pour ta TV.**
Samsung (Tizen) · LG (webOS) · Android TV et Google TV

Gratuit. Créé par **Knikt** (Gero Corp.), à qui l'on doit aussi [APL TV](https://github.com/Knikt/APL-TV), avec [dix contributeurs](#contributeurs). [aplsuite.com](https://aplsuite.com) · [r/APLSuite](https://www.reddit.com/r/APLSuite/)

![Accueil](docs/images/home.jpg)

**[▶ L'essayer dans le navigateur](https://knikt.github.io/APL-Launcher/)** : rien à installer, rien ne touche à ta TV.

[Installer](#installer) · [Quelle TV ?](#quelle-tv-) · [Debloat](#debloat-intégré) · [Nouveautés](CHANGELOG.md) · [Gratuit et Supporter](#gratuit-et-supporter) · [Contributeurs](#contributeurs) · [Aide](#aide) · [English](README.md)

</div>

---

## Ce que tu as

- **L'accueil de l'Apple TV** : un Top Shelf plein écran pour l'app sur laquelle tu es, un dock en Liquid Glass, une grille d'apps, des dossiers, des animations fluides et des sons.
- **« Continuer de regarder »** depuis tes apps (lecteurs IPTV, Stremio, [APL TV](https://github.com/Knikt/APL-TV)), et les tendances de Netflix, Prime Video, Disney+, YouTube et d'autres.
- **Centre de contrôle**, **Recherche**, **Réglages** (avec les vrais réglages d'image de ta TV), **Sources** pour les entrées HDMI, des **profils** pour la famille, un **économiseur d'écran** avec les vues aériennes.
- **À toi** : tes noms et tes icônes pour les apps, tes photos ou un **Ciel vivant** qui suit la météo dehors, un **Affichage du jour** avec tes widgets, et **À suivre** avec ton serveur Jellyfin ou Emby.
- **Pour la famille** : Qui regarde ?, un code PIN par profil, des apps verrouillées, du temps d'écran pour les enfants.
- **La télécommande fait ce que tu veux** : une autre app ou une action sur Netflix, Prime Video et les autres touches, l'image coupée avec le son qui continue, et la sonnette de Home Assistant en haut de l'écran.
- **Home ouvre APL Launcher**, deux fois Home pour le multi-apps, et la TV démarre dessus en une seconde environ.
- **Un debloat intégré** : pubs, pistage et apps ou services inutiles enlevés. [Plus bas](#debloat-intégré).
- **Se met à jour tout seul**, en **français, anglais, allemand, espagnol, portugais (Portugal et Brésil), catalan, polonais, turc et malais**.

| | | |
|---|---|---|
| ![Grille](docs/images/grid.jpg) | ![Centre de contrôle](docs/images/control-center.jpg) | ![Réglages](docs/images/settings.jpg) |
| ![Recherche](docs/images/search.jpg) | ![Sources](docs/images/sources.jpg) | ![Profils](docs/images/profiles.jpg) |

## Quelle TV ?

| TV | Sans root | Avec root |
|---|---|---|
| **Samsung** (Tizen 7 et plus ; Tizen 6 en partie) | Le launcher comme une app, installé avec [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) | **Tout**, avec [Vetro](https://github.com/andrearicci93/vetro) sur l'écran |
| **LG** (webOS) | Le launcher, par le mode développeur de LG (il faut un PC) | **Tout**, avec le Homebrew Channel ([rootée](https://e.nya.je/getroot/)) |
| **Android TV, Google TV** | **Tout** : pas besoin de root | Pas nécessaire |

Ce que le root ajoute : Home ouvre APL Launcher et la TV démarre dessus, le centre de contrôle par-dessus les apps (Samsung) ou sur la touche Guide (LG), la fermeture des apps restées ouvertes, les réglages d'image de la TV dans le launcher, et le debloat. L'installateur te le montre pour ta TV. Ce qui marche sur quel modèle : [docs/compatibility.md](docs/compatibility.md).

## Installer

Prends la ligne de ta TV. **APL Launcher Setup** (Windows) fait tout pour toi ; les autres façons se passent de PC, ou servent à le faire à la main.

| Ta TV | Avec un PC Windows | Sans ordinateur |
|---|---|---|
| **Samsung rootée** (Vetro) | [APL Launcher Setup](#apl-launcher-setup-windows) : tout | [Apps2Samsung](#apps2samsung-samsung) depuis un téléphone, puis *Régler les touches de la télécommande* dans le launcher |
| **Samsung non rootée** | Pas avec l'installateur | [Apps2Samsung](#apps2samsung-samsung) : le launcher comme une app |
| **LG rootée** (Homebrew Channel) | [APL Launcher Setup](#apl-launcher-setup-windows) : tout, en une minute environ | [Dépôt du Homebrew Channel](#homebrew-channel-lg-rootée), puis [une commande SSH](#fonctions-root-sur-lg-à-la-main) pour les fonctions root |
| **LG non rootée** | [APL Launcher Setup](#apl-launcher-setup-windows) par le mode développeur de LG | Pas possible : sans root, LG ne laisse installer des apps que depuis un PC |
| **Android TV, Google TV, Fire TV** | [APL Launcher Setup](#apl-launcher-setup-windows) avec adb | L'app [Downloader](#downloader-android-tv) sur la TV, code **9890834** |

Tous les fichiers sont dans la [dernière version](https://github.com/Knikt/APL-Launcher/releases/latest).

### APL Launcher Setup (Windows)

Pour toutes les TV, rootées ou non. Windows 10 ou 11, sur le même réseau que la TV.

1. **Télécharge APL Launcher Setup** (`APL-Launcher-Setup.exe`) depuis la [dernière version](https://github.com/Knikt/APL-Launcher/releases/latest) et ouvre-le. Si Windows dit que l'app n'est pas signée : *Informations complémentaires › Exécuter quand même*.
2. **Choisis ta TV** et dis si elle est rootée. L'installateur montre ce que tu auras, et ce qui manque sans root.

   <img src="docs/images/setup/fr-your-tv.png" alt="APL Launcher Setup : choisir sa TV" width="720">

3. **Tape l'adresse IP de la TV** (ou clique sur **Rechercher**) et clique sur **Installer**. Ajoute tes clés gratuites YouTube et Fanart.tv si tu en as. La clé TMDB est facultative : sans elle, les films et séries du Top Shelf en direct passent par le serveur d'APL Suite.

   <img src="docs/images/setup/fr-install-lg.png" alt="APL Launcher Setup : installer sur une TV LG" width="720">

Ce qu'il fait sur chaque TV :
- **Samsung (rootée)** : fabrique APL Launcher avec tes clés, le signe avec ton certificat Samsung et l'installe par Vetro. Il faut Tizen Studio et le certificat sur le PC : l'installateur les vérifie et te dit quoi faire. Ses pages **Optimiser** et **Restaurer** sont aussi pour Samsung.
- **LG rootée** : fabrique le paquet avec tes clés et l'envoie en SSH (utilisateur `root`, mot de passe `alpine` sauf si tu l'as changé), l'installe, puis active les fonctions root et le debloat. Testé sur une LG OLED G5 (webOS 26) avec le Homebrew Channel 0.7.3.
- **LG non rootée** : installe par l'app **Developer Mode** de LG (un compte développeur LG gratuit ; active *Dev Mode Status*, puis *Key Server*, et tape sa phrase secrète dans l'installateur). APL Launcher renouvelle tout seul les 1000 heures du mode développeur.
- **Android TV** : trouve adb (ou télécharge une fois les platform-tools de Google), installe le launcher et APL Launcher Home Button, active le service des boutons du module (Home ouvre APL Launcher) et autorise le launcher à s'afficher par-dessus les apps (son Centre de contrôle sur l'app au premier plan). Active d'abord le *débogage USB* ou le *débogage réseau* dans les *Options pour les développeurs* de la TV (*Paramètres › Préférences de l'appareil › À propos*, appuie sept fois sur OK sur *Build*).

Le guide complet, étape par étape : [docs/installation.md](docs/installation.md) (en anglais).

### Homebrew Channel (LG rootée)

Sans ordinateur. Sur la TV, ouvre le **Homebrew Channel**, puis *Settings* › **Add repository**, tape

`https://raw.githubusercontent.com/Knikt/APL-Launcher/main/webos/repo/apps.json`

reviens à la liste, ouvre **APL Launcher** et choisis **Install**. Les nouvelles versions s'y affichent aussi.

### Fonctions root sur LG, à la main

Installé depuis le Homebrew Channel, APL Launcher marche comme sur une TV sans root. Pour les fonctions root (Home ouvre APL Launcher, réglages d'image de la TV, fermeture des apps, Guide = centre de contrôle, debloat, mises à jour bloquées), lance une fois en SSH, depuis un PC ou une app SSH sur ton téléphone (utilisateur `root`, mot de passe `alpine`) :

```sh
wget -qO- https://raw.githubusercontent.com/Knikt/APL-Launcher/main/webos/root/install.sh | sh
```

Pour tout annuler : `sh /media/developer/apl-debloat/uninstall.sh`. Détails : [webos/root/README.md](webos/root/README.md).

### Downloader (Android TV)

Sans ordinateur. Installe l'app **Downloader** (d'AFTVnews) sur la TV, ouvre-la et tape le code **9890834** (ou le lien complet `https://github.com/Knikt/APL-Launcher/releases/latest/download/apl-launcher-android.apk`).

C'est toujours la dernière version. Installe-la, puis ouvre APL Launcher : il demande ce qu'il faut pour Home.

Pour le bouton Home (Home, l'appui long sur Home et ⏯ par-dessus les apps), ajoute **APL Launcher Home Button**, une petite seconde app : `https://github.com/Knikt/APL-Launcher/releases/latest/download/apl-launcher-home-button.apk`. Elle est à part car Google Play Protect bloque toute app installée hors du Play Store qui utilise l'accessibilité : désactive *Analyser les applications avec Play Protect* (Play Store › profil › Paramètres › Play Protect) le temps de l'installer, puis réactive-le. Le launcher l'explique dans *Réglages › Android TV* ([docs/android.md](docs/android.md)).

### adb, à la main (Android TV)

```sh
adb connect <ip-de-la-tv>
adb install -r apl-launcher-android.apk
adb install -r apl-launcher-home-button.apk
```

Puis ouvre APL Launcher une fois. Plus de détails, dont la touche Home : [docs/android.md](docs/android.md).

### Apps2Samsung (Samsung)

Depuis un téléphone ou un PC, [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) signe et installe `apl-launcher-full-vX.Y.Z.wgt` (Tizen 7 et plus) pour ton écran ; sur Tizen 6, la paire `tizen60` ou `tizen65`. Avec Vetro, ouvre ensuite *Réglages › Télécommande et appareils › Régler les touches de la télécommande* dans le launcher. Sur macOS ou Linux, `scripts/install-via-vetro.py` installe aussi par Vetro ([guide](docs/installation.md)).

## Debloat intégré

| TV | Ce qui est enlevé | Annuler |
|---|---|---|
| **Samsung** (avec Vetro) | La page **Optimiser** de l'installateur : apps inutilisées, pubs de Samsung, pistage de ce que tu regardes et Bixby, domaines de pub bloqués. Elle montre toute la liste et attend ton accord. [Détails](docs/optimizer.md) | Page **Restaurer** |
| **LG** (rootée) | Les pubs de LG, le pistage LivePlus, la télémétrie, les suggestions et une douzaine de services inutiles (environ 390 Mo de mémoire libérés sur une OLED G5). Les mises à jour du logiciel de la TV sont bloquées, pour qu'elles n'enlèvent pas le root. AirPlay, Chromecast, ThinQ et les apps de streaming marchent toujours. [Détails](webos/root/README.md) | Une commande, ou l'interrupteur de l'installateur |
| **Android TV** | Rien n'est enlevé : le launcher de la TV reste simplement derrière APL Launcher. | Rien à annuler |

Rien n'est supprimé du système de la TV : tout est seulement coupé, et revient.

## Mises à jour

- **Samsung** : APL Launcher se met à jour tout seul depuis ce dépôt, et revient à la version installée si une nouvelle ne démarre pas.
- **LG** : le Homebrew Channel montre les nouvelles versions (si tu l'as installé depuis son dépôt), sinon relance l'installateur.
- **Android TV** : relance l'installateur, ou installe le nouveau `.apk`.

Les nouveautés : [CHANGELOG.md](CHANGELOG.md).

## APL TV

**[APL TV](https://github.com/Knikt/APL-TV)** est le lecteur qui va avec APL Launcher : la TV en direct avec un vrai guide, les films, les séries et le sport depuis tes propres playlists M3U, comptes Xtream, portails Stalker, addons Stremio et serveurs Plex, Jellyfin ou Emby, dans le même style. Sur Samsung, LG, Android TV et Fire TV, iPhone et iPad, téléphones Android, Windows, Mac, Linux, Steam Deck et [le web](http://web.aplsuite.com). Son « Continuer de regarder » et tes chaînes favorites s'affichent sur l'accueil d'APL Launcher, et une seule formule vaut pour les deux applis. Il est livré sans chaîne ni fournisseur : utilise-le avec des contenus que tu as le droit de regarder.

## Aide

- [Installation pas à pas](docs/installation.md) · [Compatibilité](docs/compatibility.md) · [Guide d'utilisation](docs/user-guide.md) · [Dépannage](docs/troubleshooting.md) (en anglais)
- Samsung : [Optimiser](docs/optimizer.md) · LG : [scripts root](webos/root/README.md) · Android : [touche Home et plus](docs/android.md)

**C'est sans risque ?** Rien n'est supprimé du système de la TV. Sur Samsung, **Restaurer** annule tout ; sur LG, `sh /media/developer/apl-debloat/uninstall.sh` ; sur Android, désinstalle l'app.

**Ça lance des apps Android sur Samsung ou LG ?** Non : Tizen et webOS ne peuvent pas les faire tourner, root ou pas.

**Quelque chose ne marche pas ?** *Réglages › Assistance › Envoyer un rapport* envoie ce que le launcher vient de faire et te donne un code : mets-le dans ton [issue](https://github.com/Knikt/APL-Launcher/issues). Après un plantage, le launcher demande avant d'envoyer quoi que ce soit. [Ce que contient un rapport](docs/user-guide.md#when-something-goes-wrong)

Pour tout ce qui est privé (presse, partenariats, licences), écris à [contact@aplsuite.com](mailto:contact@aplsuite.com).

## Gratuit et Supporter

APL Launcher est gratuit et sans pub. Je le fais sur mon temps libre, avec l'aide de ses contributeurs. **Tout ce qui était gratuit le reste** : toute la version 2.0, chaque fonction à laquelle un contributeur a participé, et des nouveautés aussi, comme Mes abonnements, les Heures calmes et les économiseurs d'écran qui se relaient.

S'il te plaît, tu peux devenir [Supporter](https://aplsuite.com/supporter). Une seule formule vaut pour APL Launcher et APL TV : qui l'a dans l'une l'a dans l'autre, au même prix. Dans le launcher, elle ajoute :

- **Styles** : le fond, les icônes et le verre changent ensemble, avec des packs d'icônes.
- **Album de famille** depuis ton propre serveur Immich, **ta vidéo** ou les visuels de ce que tu regardes derrière l'accueil.
- **Horloges StandBy** et **Musée**, deux économiseurs d'écran.
- **Ce soir** : trois titres qui tiennent dans le temps que tu as. **Scènes** : les lumières, l'image, le son et une app en un appui.
- **Sonnette en direct** et **Activités en direct** : la caméra bouge, et un match ou un minuteur reste dans une petite capsule en haut.
- **Un seul écran d'accueil** : le même sur chaque télé avec ton compte, chiffré avant de partir.

| Styles | Horloges En veille | Musée |
|---|---|---|
| ![Styles](docs/images/styles.jpg) | ![Horloges En veille](docs/images/standby.jpg) | ![Musée](docs/images/museum.jpg) |

## Contributeurs

Les issues et les pull requests sont les bienvenues : [CONTRIBUTING.md](CONTRIBUTING.md). Ces personnes ont écrit une partie d'APL Launcher. Ce qu'elles ont apporté est gratuit, et le reste pour tout le monde.

| Qui | Ce qu'elles ont apporté |
|---|---|
| [skjnldsv](https://github.com/skjnldsv) (John Molakvoæ) | Liquid Glass pour le dock et le centre de contrôle, les fonds que le launcher dessine, la Recherche, les Sources, les menus des Réglages, Démarrer sur APL Launcher, 5 à 7 apps par rangée, tes propres rangées Plex et Spotify dans le Top Shelf, APL Launcher sur The Frame |
| [BPHvZ](https://github.com/BPHvZ) (Bart van Zeist) | L'installation depuis un Mac ou Linux par Vetro, Apple Music et OmegaTube reconnus sur Samsung |
| [praneetchoudhary0-droid](https://github.com/praneetchoudhary0-droid) | Les fonds dynamiques, l'app Maison pour Home Assistant, les bandes-annonces en plein écran, la grille du centre de contrôle, les fonds gardés en mémoire, les réglages qui survivent à une TV coupée au mur |
| [exzos28](https://github.com/exzos28) | Les paquets pour Apps2Samsung, la tuile Smart Hub, le paquet complet dans l'installateur |
| [klaganowski](https://github.com/klaganowski) (Krzysztof Łaganowski) | Le polonais, les dossiers qui sont gardés, le thème automatique selon le soleil de chez toi, les rangées dans Modifier, un décodeur satellite dans les Sources |
| [heeeedi](https://github.com/heeeedi) | L'allemand, Home dans APL TV, À l'allumage, une image pour la dernière chaîne |
| [deivids84](https://github.com/deivids84) | Le catalan |
| [fofmbarros](https://github.com/fofmbarros) | Le portugais du Portugal, le réveil sans le sélecteur d'apps |
| [tolfo97](https://github.com/tolfo97) | Le portugais du Brésil |
| [9M2PJU](https://github.com/9M2PJU) | Le malais |

Et merci à toutes les personnes qui signalent un problème, essaient une version sur leur TV ou envoient une idée.

## Licence

APL Launcher est créé par Knikt (Gero Corp.). Le code est visible par tous et utilisable en privé, sous [licence PolyForm Strict 1.0.0](LICENSE) : il ne peut pas être republié, modifié ou non, ni utilisé commercialement. Les versions jusqu'à la 2.0.0 restent sous licence MIT ([THIRD-PARTY.md](THIRD-PARTY.md)). APL Launcher est un projet indépendant, sans lien avec Apple, Samsung, LG, Google ou Amazon ; leurs marques et logos appartiennent à leurs propriétaires. Les crédits complets sont dans le [README en anglais](README.md#license-trademarks-and-credits).
