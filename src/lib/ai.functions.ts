import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { callJson } from "./ai.server";
import { SPECIALISTS } from "../engine-bridge/specialists";
import { TUNABLE } from "../engine-bridge/blueprint";

const KINDS = ["character", "vehicle", "ground", "building", "nature", "prop"] as const;

export interface AnalyzeResult {
  projectName: string;
  categories: { name: string; kind: (typeof KINDS)[number]; assets: { name: string; prompt: string }[] }[];
}

export interface RefineResult {
  summary: string;
  color: string | null;
  secondaryColor: string | null;
  changes: { key: string; value: number }[];
  recommendations: string[];
}

export const analyzeBrief = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ brief: z.string().min(3).max(4000) }).parse(d))
  .handler(async ({ data }): Promise<{ result: AnalyzeResult | null; error: string | null }> => {
    try {
      const result = await callJson<AnalyzeResult>(
        `Tu es directeur technique d'un studio de jeux 3D open-world. À partir du brief, produis les onglets d'assets nécessaires (en français).
Utilise notamment, si pertinents : "Joueur & PNJ" (character), "Véhicules" (vehicle), "Sols & Asphalte" (ground), "Maisons & Bâtiments" (building), "Forêt & Nature" (nature), et tout élément spécifique détecté (ex. "Armes", "Météo" → prop).
Pour chaque onglet, 2 à 4 assets avec un nom court (ex. "Héros (Joueur)", "Agent PNJ", "Voiture Police") et un prompt visuel précis. Le personnage joueur contient "Joueur" dans son nom.`,
        data.brief,
        "studio_architecture",
        {
          type: "object",
          additionalProperties: false,
          required: ["projectName", "categories"],
          properties: {
            projectName: { type: "string" },
            categories: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["name", "kind", "assets"],
                properties: {
                  name: { type: "string" },
                  kind: { type: "string", enum: [...KINDS] },
                  assets: {
                    type: "array",
                    items: { type: "object", additionalProperties: false, required: ["name", "prompt"], properties: { name: { type: "string" }, prompt: { type: "string" } } },
                  },
                },
              },
            },
          },
        },
      );
      return { result, error: null };
    } catch {
      return { result: null, error: "L'analyse IA est indisponible pour le moment." };
    }
  });

const refineSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "color", "secondaryColor", "changes", "recommendations"],
  properties: {
    summary: { type: "string" },
    color: { type: ["string", "null"] },
    secondaryColor: { type: ["string", "null"] },
    changes: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["key", "value"], properties: { key: { type: "string", enum: Object.keys(TUNABLE) }, value: { type: "number" } } },
    },
    recommendations: { type: "array", items: { type: "string" } },
  },
};

export const refineAsset = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        mode: z.enum(["generate", "correction", "specialist"]),
        specialistId: z.string().max(40).optional(),
        assetName: z.string().max(120),
        kind: z.enum(KINDS),
        prompt: z.string().max(2000),
        request: z.string().max(2000),
        params: z.record(z.string(), z.unknown()),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<{ result: RefineResult | null; error: string | null }> => {
    const spec = SPECIALISTS.find((s) => s.id === data.specialistId);
    const role = spec
      ? `Tu es ${spec.name}, expert de : ${spec.focus}. Cible : jeu réaliste jouable sur smartphone à 60 FPS.`
      : "Tu es artiste technique 3D senior d'un studio open-world.";
    const task =
      data.mode === "generate"
        ? "Génère les paramètres de l'asset à partir de son prompt."
        : data.mode === "correction"
          ? "Applique précisément la correction demandée, en ne modifiant que ce qui est nécessaire."
          : "Fais une passe experte de micro-polissage sur ton domaine.";
    try {
      const result = await callJson<RefineResult>(
        `${role} ${task}
Tu modifies un asset via des paramètres. color/secondaryColor : hex #RRGGBB ou null pour ne pas changer (personnage : color = vêtements, secondaryColor = peau ; véhicule : carrosserie / jantes ; sol : couleur de base / marquages ; bâtiment : murs / fenêtres-toit ; nature : feuillage / tronc).
changes : uniquement les clés pertinentes pour ce type d'asset, avec les plages : ${JSON.stringify(TUNABLE)}. shape.* sont des multiplicateurs de proportions (ex. raccourcir un capot → shape.length < 1).
summary : une phrase en français décrivant ce qui a été appliqué. recommendations : 0 à 4 recommandations techniques concrètes de ton domaine (en français) pour l'intégration moteur, que les paramètres ne couvrent pas.`,
        JSON.stringify({ asset: data.assetName, type: data.kind, prompt: data.prompt, demande: data.request, parametresActuels: data.params }),
        "asset_refinement",
        refineSchema,
      );
      return { result, error: null };
    } catch {
      return { result: null, error: "L'IA est indisponible pour le moment, réessaie dans un instant." };
    }
  });

export const chooseCatalogAsset = createServerFn({method:"POST"})
  .inputValidator(d=>z.object({name:z.string().max(200),kind:z.enum(KINDS),prompt:z.string().max(2000),candidates:z.array(z.object({id:z.string().max(120),name:z.string().max(200),tags:z.array(z.string().max(120)).max(30)})).max(40)}).parse(d))
  .handler(async({data}):Promise<{id:string|null;reason:string}>=>{
    try { const result=await callJson<{id:string|null;reason:string}>("Tu es responsable sourcing d’assets 3D réalistes. Choisis le modèle CC0 correspondant réellement à l’objet demandé parmi les candidats. Ne remplace JAMAIS un personnage par un meuble, un véhicule par un tonneau ni un bâtiment par un petit accessoire. Si aucun candidat ne représente ce type d’objet, retourne id:null avec une raison en français. Aucune invention de modèle ni URL.",JSON.stringify(data),"catalog_choice",{type:"object",additionalProperties:false,required:["id","reason"],properties:{id:{type:["string","null"]},reason:{type:"string"}}});return data.candidates.some(c=>c.id===result.id)?result:{id:null,reason:result.reason}; }catch{return {id:null,reason:"La sélection IA est indisponible. Tu peux choisir un modèle dans Assets réalistes."};}
  });
