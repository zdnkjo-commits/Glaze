## Glaze 0.9.5 : corrections et finitions 🔧

**Bugs visuels corrigés**
- Certaines pages et panneaux pouvaient rester à moitié transparents quand la fenêtre n'était pas au premier plan. C'est réglé : seules les animations de décor se mettent en pause.
- La barre d'adresse, la recherche dans la page, la palette Ctrl+K et les boutons des fenêtres de confirmation n'avaient pas la bonne police ni la bonne taille. C'est corrigé.
- Un onglet pouvait rejouer son animation d'ouverture sans raison.
- Le bouton « couleur personnalisée » ressemblait à une deuxième pastille rose. C'est maintenant un rond arc-en-ciel avec un +.
- Le bouton principal des fenêtres de confirmation était trop pâle en thème clair.

**Bugs techniques corrigés**
- Un nouvel onglet pouvait s'ouvrir avec l'ancien thème ou l'ancienne couleur juste après un changement.
- Les chiffres de la page d'accueil (pubs bloquées, mémoire…) se mettent à jour dès que tu reviens sur l'onglet.
- Fini la fausse alerte « veut accéder à son stockage » (captchas, VirusTotal) et les phrases d'autorisation mal tournées.
- Les mises à jour s'installaient seulement en quittant Glaze, ce qui n'arrivait presque jamais avec le mode arrière-plan. Maintenant, elles s'installent toutes seules quand Glaze est rangé près de l'horloge, et il se relance discrètement.
