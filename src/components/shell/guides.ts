/**
 * "Comment ça marche ?" — one short guide per screen, shown folded at the top of the page.
 * Rules: one action per step, sentences under 14 words, the words of the screen's buttons.
 */
export interface Guide {
  /** What the screen is for, in one sentence. */
  goal: string;
  steps: string[];
  /** One useful thing people often miss. */
  tip?: string;
}

const G: [RegExp, Guide][] = [
  [/^\/$/, {
    goal: "Voir en un coup d'œil ce que le restaurant a gagné et ce qu'il faut faire.",
    steps: [
      "Choisissez la période en haut : Aujourd'hui, Hier, 7 jours…",
      "Lisez « Vous avez gagné » : ventes moins marchandise, pertes, charges et salaires.",
      "Regardez « À commander » pour savoir quoi acheter avant la rupture.",
      "Touchez « Alertes » en haut pour voir les problèmes à régler.",
    ],
    tip: "Le chiffre du jour bouge à chaque vente : il est complet le soir.",
  }],
  [/^\/scanner/, {
    goal: "Voir ce qui reste, et faire entrer ou sortir un article en le scannant.",
    steps: [
      "Scannez un département : la liste de ce qui reste dedans s'affiche.",
      "Scannez un article : le département et la quantité sont déjà remplis. Changez-les si besoin.",
      "Touchez « Entrée » s'il arrive, « Sortie » s'il est utilisé, « Déplacer » s'il change de département.",
      "Produit abîmé ou périmé ? Touchez « Jeter ». Le compte est faux ? Touchez « Corriger le compte ».",
      "Erreur ? Touchez « Annuler » dans le message vert, ou dans « Derniers gestes ».",
      "Pas de code-barres ? Touchez « Chercher » et tapez le nom.",
    ],
    tip: "« Code mal lu » : le lecteur s'est trompé d'un chiffre. Scannez encore.",
  }],
  [/^\/deplacer/, {
    goal: "Changer un produit de lieu, sans scanner.",
    steps: [
      "Touchez le produit. Tapez son nom pour le trouver plus vite.",
      "Touchez le lieu d'où il part : la quantité sur place est écrite dessous.",
      "Touchez le lieu où il va, puis indiquez la quantité. « Tout » déplace tout.",
      "Touchez le grand bouton « Déplacer ».",
    ],
    tip: "Le stock total ne change pas : seul le lieu change.",
  }],
  [/^\/etiquettes/, {
    goal: "Imprimer un code-barres pour chaque produit et chaque lieu.",
    steps: [
      "Choisissez les étiquettes : les départements, une famille d'articles, ou tout. L'aperçu montre la feuille.",
      "Touchez « Planche A4 » pour les feuilles de 65, ou « Imprimer en grand ».",
      "Collez celle du département sur sa porte, celle de l'article sur son bac. Elle marche dans tous les départements.",
      "Dans « Scanner », ces étiquettes sont reconnues tout de suite.",
    ],
    tip: "Une étiquette reste valable tant que l'article ou le département existe.",
  }],
  [/^\/produits\/./, {
    goal: "Tout savoir sur un produit : stock, prix, mouvements.",
    steps: [
      "Lisez le stock actuel et sa valeur en haut.",
      "Regardez « Où est le stock » et touchez « Déplacer » pour changer de lieu.",
      "Touchez « Modifier » pour changer le nom, l'unité ou le stock minimum.",
      "Descendez pour voir chaque entrée et chaque sortie.",
    ],
    tip: "Un stock en rouge sous zéro veut dire : vendu sans achat saisi. Recomptez-le.",
  }],
  [/^\/produits/, {
    goal: "Voir tout ce que vous avez en stock et ce qui manque.",
    steps: [
      "Cherchez un produit avec la barre de recherche.",
      "Filtrez par catégorie ou par état : rupture, bas, normal.",
      "Touchez un produit pour voir son détail.",
      "Touchez « Scanner » ou « Achat rapide » pour faire entrer de la marchandise.",
    ],
    tip: "Le stock baisse tout seul à chaque vente, grâce aux recettes.",
  }],
  [/^\/achat-rapide/, {
    goal: "Saisir un achat payé sur place : marché, boulangerie, dépannage.",
    steps: [
      "Choisissez où vous avez acheté, en haut.",
      "Touchez chaque produit acheté.",
      "Tapez la quantité et le prix payé.",
      "Touchez « Répartir entre les lieux » si une part va ailleurs ou est consommée tout de suite.",
      "Choisissez le paiement, puis touchez « Enregistrer l'achat ».",
    ],
    tip: "Ce que vous ne répartissez pas reste dans le lieu principal du produit.",
  }],
  [/^\/comptage\/produits/, {
    goal: "Choisir les produits à compter chaque soir.",
    steps: [
      "Cochez les produits chers ou qui disparaissent vite.",
      "Gardez une liste courte : 10 à 15 produits suffisent.",
      "Touchez « Enregistrer ».",
    ],
  }],
  [/^\/comptage/, {
    goal: "Compter les produits importants pour corriger le stock.",
    steps: [
      "Choisissez « Tout le stock » ou un seul lieu, en haut.",
      "Comptez ce qu'il y a vraiment sur l'étagère.",
      "Tapez la quantité de chaque produit compté.",
      "Laissez vide ce que vous n'avez pas compté.",
      "Touchez « Enregistrer le comptage ».",
    ],
    tip: "Le chiffre attendu est caché exprès : on compte mieux sans le connaître.",
  }],
  [/^\/ventes\/saisie/, {
    goal: "Saisir les ventes d'une journée sans passer par la caisse.",
    steps: [
      "Choisissez la date en bas.",
      "Tapez combien de fois chaque plat a été vendu.",
      "Touchez « Enregistrer les ventes ».",
    ],
    tip: "Une faute de frappe ? Le reste de votre saisie est gardé.",
  }],
  [/^\/ventes\/import/, {
    goal: "Ajouter des ventes depuis un fichier d'une autre caisse.",
    steps: [
      "Collez les lignes : date ; plat ; quantité ; prix.",
      "Touchez « Importer les ventes ».",
      "Une ligne refusée ? Corrigez-la : le reste de votre texte est gardé.",
    ],
  }],
  [/^\/ventes/, {
    goal: "Retrouver toutes les ventes d'un jour.",
    steps: [
      "Changez de jour avec les flèches en haut.",
      "Touchez « Annuler » sur un ticket fait par erreur.",
      "Lisez « Vendus ce jour » pour voir les plats qui marchent.",
    ],
    tip: "Annuler une vente remet automatiquement les ingrédients en stock.",
  }],
  [/^\/recettes\/./, {
    goal: "Dire ce que contient un plat, pour que le stock baisse tout seul.",
    steps: [
      "Choisissez chaque ingrédient et sa quantité pour une portion.",
      "Ajoutez une perte en % si une partie est jetée : épluchures, os.",
      "Touchez « Enregistrer la recette » : le coût et la marge s'affichent.",
      "Ajoutez une photo et une description pour la tablette des clients.",
    ],
  }],
  [/^\/recettes/, {
    goal: "Gérer la carte : plats, prix, coût et marge.",
    steps: [
      "Touchez « Ajouter » pour créer un plat ou une préparation.",
      "Touchez un plat pour remplir sa recette.",
      "Repérez les marges en rouge : ces plats rapportent peu.",
    ],
    tip: "Un plat sans recette se vend, mais le stock ne baisse pas.",
  }],
  [/^\/preparations/, {
    goal: "Suivre ce que vous préparez à l'avance : bissara, pâtes, sauces.",
    steps: [
      "Touchez « Préparer » quand vous faites une préparation.",
      "Tapez la quantité faite : les ingrédients utilisés s'affichent.",
      "Touchez « Enregistrer » : les ingrédients sortent, la préparation entre.",
    ],
    tip: "« Suivre en stock » sert aux préparations faites le matin en quantité.",
  }],
  [/^\/ecarts/, {
    goal: "Voir l'argent perdu entre ce que dit le logiciel et ce qui est compté.",
    steps: [
      "Lisez le total des écarts du mois en haut.",
      "Regardez les produits avec les plus gros écarts.",
      "Cherchez la cause : vol, oubli d'achat, portions trop grosses.",
    ],
    tip: "Un écart vient d'un comptage : comptez souvent les produits chers.",
  }],
  [/^\/pertes/, {
    goal: "Noter ce qui est jeté, cassé ou perdu, et ce que ça coûte.",
    steps: [
      "Touchez « Déclarer une perte ».",
      "Choisissez le produit, la quantité et la raison.",
      "Touchez « Enregistrer » : le stock baisse.",
    ],
    tip: "Déclarer les pertes évite de les retrouver en écart inexpliqué.",
  }],
  [/^\/inventaires\/./, {
    goal: "Compter tout le stock d'un coup, produit par produit.",
    steps: [
      "Comptez chaque produit et tapez la quantité.",
      "Enregistrez au fur et à mesure : rien n'est perdu.",
      "Touchez « Valider l'inventaire » quand tout est compté.",
    ],
    tip: "La validation corrige le stock et enregistre chaque écart.",
  }],
  [/^\/inventaires/, {
    goal: "Faire un inventaire complet, par exemple en fin de mois.",
    steps: [
      "Choisissez la famille à compter, puis « Commencer un inventaire ».",
      "Ouvrez-le et comptez produit par produit.",
      "Validez-le à la fin pour corriger le stock.",
    ],
  }],
  [/^\/mouvements/, {
    goal: "Retrouver chaque entrée et chaque sortie de stock.",
    steps: [
      "Filtrez par produit, par type ou par date.",
      "Touchez « Annuler » sur un mouvement fait par erreur.",
    ],
    tip: "Rien n'est effacé : une annulation ajoute un mouvement inverse.",
  }],
  [/^\/materiel/, {
    goal: "Suivre la vaisselle et le matériel : tasses, assiettes, verres.",
    steps: [
      "Lisez combien il en reste de chaque.",
      "Déclarez la casse dans « Pertes ».",
      "Ajoutez les achats avec « Achat rapide ».",
    ],
  }],
  [/^\/commandes\/nouvelle/, {
    goal: "Préparer un bon de commande pour un fournisseur.",
    steps: [
      "Choisissez le fournisseur en haut.",
      "Tapez le nombre de colis pour chaque produit.",
      "Vérifiez le prix du colis.",
      "Touchez « Enregistrer la commande ».",
    ],
    tip: "Après l'enregistrement, touchez « Envoyer par WhatsApp » : le message est déjà écrit.",
  }],
  [/^\/commandes\/./, {
    goal: "Envoyer la commande au fournisseur, puis recevoir la livraison.",
    steps: [
      "Touchez « Envoyer par WhatsApp », vérifiez le message, puis envoyez.",
      "Comptez les colis reçus et corrigez le nombre si besoin.",
      "Corrigez le prix si la facture est différente.",
      "Tapez le numéro du bon de livraison.",
      "Touchez « Valider la réception ».",
    ],
    tip: "Livraison incomplète ? Validez ce qui est arrivé, le reste attend.",
  }],
  [/^\/commandes/, {
    goal: "Suivre les commandes aux fournisseurs.",
    steps: [
      "Touchez « Nouvelle commande » pour commander.",
      "Touchez une commande pour la recevoir à la livraison.",
    ],
  }],
  [/^\/fournisseurs/, {
    goal: "Garder les contacts et les conditions de vos fournisseurs.",
    steps: [
      "Touchez « Ajouter un fournisseur ».",
      "Notez le téléphone et le délai de livraison.",
      "Touchez un fournisseur pour voir ses produits et ses commandes.",
    ],
  }],
  [/^\/prix/, {
    goal: "Voir quand un fournisseur augmente ses prix.",
    steps: [
      "Lisez les hausses récentes en haut.",
      "Comparez les fournisseurs pour un même produit.",
    ],
    tip: "Un prix qui monte réduit la marge de chaque plat qui l'utilise.",
  }],
  [/^\/charges/, {
    goal: "Noter toutes les dépenses : loyer, factures, gaz, maintenance.",
    steps: [
      "Touchez « Ajouter une charge ».",
      "Tapez le libellé, le montant et choisissez la catégorie.",
      "Pour une réparation, écrivez ce qui a été réparé dans « Maintenance ».",
      "Touchez « Enregistrer la charge ».",
    ],
    tip: "Le loyer et les abonnements se mettent dans « Charges automatiques ».",
  }],
  [/^\/salaires/, {
    goal: "Suivre les salaires, les avances et les paiements.",
    steps: [
      "Touchez « Ajouter un employé » pour un nouveau salarié.",
      "Touchez « Avance » quand un employé prend de l'argent.",
      "Touchez « Payer » en fin de mois : les avances sont retirées.",
    ],
    tip: "CNSS, AMO et IR sont calculés pour vous.",
  }],
  [/^\/direction\/stock/, {
    goal: "Voir ce que contient chaque département, et où se trouve chaque produit.",
    steps: [
      "Touchez un département : ses articles s'affichent avec leur quantité et leur valeur.",
      "Touchez « Par produit » pour voir un produit dans tous les départements.",
      "Touchez « Excel » pour emporter le tableau.",
    ],
    tip: "Rien à saisir ici : les chiffres suivent les entrées, les sorties et les ventes.",
  }],
  [/^\/direction/, {
    goal: "Voir les chiffres du restaurant et les comparer à la période d'avant.",
    steps: [
      "Choisissez la période, ou deux dates.",
      "Lisez le gain en haut, puis les chiffres en dessous.",
      "La flèche verte ou rouge compare avec la période d'avant, de même durée.",
      "Touchez « Excel » pour emporter les chiffres jour par jour.",
    ],
    tip: "Rien à saisir ici : cette page sert seulement à lire.",
  }],
  [/^\/rapports/, {
    goal: "Voir les ventes, les charges et les salaires d'une période, et les exporter.",
    steps: [
      "Choisissez la période, ou deux dates.",
      "Dans « Meilleures ventes », filtrez par famille ou par nom de plat.",
      "Lisez les charges, les salaires, les achats et les pertes.",
      "Touchez « Excel » sur un tableau pour l'ouvrir dans Excel.",
    ],
    tip: "Le fichier Excel suit la période et les filtres choisis.",
  }],
  [/^\/equipe/, {
    goal: "Donner à chacun l'accès dont il a besoin, pas plus.",
    steps: [
      "Touchez « Ajouter une personne ».",
      "Choisissez son rôle : caissier, cuisine, gérant…",
      "Désactivez l'accès d'une personne qui part.",
    ],
  }],
  [/^\/parametres/, {
    goal: "Régler le restaurant : nom, adresse, catégories.",
    steps: [
      "Changez le nom et l'adresse affichés sur les tickets.",
      "Ajoutez ou renommez les catégories de produits et de charges.",
    ],
  }],
  [/^\/caisse\/tickets/, {
    goal: "Retrouver les tickets du jour.",
    steps: [
      "Touchez un ticket pour le voir ou le réimprimer.",
      "Touchez « Annuler » sur un ticket fait par erreur.",
    ],
    tip: "Un ticket annulé remet ses ingrédients en stock.",
  }],
  [/^\/caisse\/cloture/, {
    goal: "Fermer la caisse le soir et vérifier l'argent.",
    steps: [
      "Comptez les billets et les pièces du tiroir.",
      "Tapez le montant compté.",
      "Lisez l'écart avec ce que la caisse attend.",
    ],
  }],
  [/^\/caisse/, {
    goal: "Encaisser une commande.",
    steps: [
      "Touchez les plats commandés.",
      "Choisissez « Sur place » ou « À emporter ».",
      "Touchez « Encaisser », puis espèces ou carte.",
      "Une commande de la tablette apparaît en haut : touchez-la, modifiez-la si le client le demande, puis « Confirmer la commande ».",
      "Une commande confirmée passe en vert : touchez-la pour l'encaisser.",
      "Le client paie plus tard ? Touchez « Garder la commande » : elle reste en haut de l'écran.",
      "Pour y ajouter un plat : touchez la commande, puis « Ajouter des articles depuis le menu ».",
    ],
    tip: "« Remise » sert aux réductions et aux plats offerts.",
  }],
];

export function guideFor(path: string): Guide | null {
  return G.find(([re]) => re.test(path))?.[1] ?? null;
}
