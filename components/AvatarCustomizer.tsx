import React, { useState, useEffect, useRef } from 'react';
import {
  AgentStatus,
  AvatarConfig,
  EyelashStyle,
  EyeShape,
  EyebrowShape,
  FaceShape,
  GlabellaCreaseStyle,
  HairStyle,
  LightDirection,
  MouthShape,
  NoseShape,
  EarShape,
  EarSize,
  EarringStyle,
  SavedAvatarModel,
  Sentiment,
  SkinTexture,
  BeautyMarkStyle,
  ClothingStyle,
  ClothingPattern,
  ClothingAccessory,
  BottomStyle,
  FootwearStyle,
  BodyType,
  BodyPose,
  LegPose,
  PersonalityMode,
  Voice,
  AvatarModality,
  AvatarSceneMode,
  BrazilRegionId,
  ChairStyle,
  NewsCategory,
  TalkShowConfig,
  TalkShowTopicPreset,
  CompanyLogoPlacement,
} from '../types';
import Face, { EXAGGERATED_EXPR_SHOWCASE_ORDER, MicroExpressionKind } from './Face';
import { GESTURE_SHOWCASE_ORDER } from './HandGestures';
import { processCompanyLogoFile } from '../utils/logoProcessor';
import {
  AVATAR_MODALITY_LIST,
  BRAZIL_ONLY_REGIONS,
  US_ONLY_REGIONS,
  CHAIR_STYLE_OPTIONS,
  CHARACTER_CREATOR_PRESETS,
  DEFAULT_TALK_SHOW_CONFIG,
  formatAvatarHeightMeters,
  getDefaultAvatarHeight,
  LUCAS_PRESET_CONFIG,
  NEWS_CATEGORY_OPTIONS,
  normalizeAvatarConfig,
  resolveAvatarHeight,
  SOFIA_PRESET_CONFIG,
  TALK_SHOW_PRESETS,
} from '../utils/avatarModalities';

interface AvatarCustomizerProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (config: AvatarConfig) => void;
  initialConfig: AvatarConfig;
  onAnalyze: (base64Data: string, mimeType: string) => Promise<AvatarConfig | null>;
  savedModels: SavedAvatarModel[];
  onSaveModel: (name: string, config: AvatarConfig) => void;
  onDeleteModel: (id: string) => void;
}

interface ReferenceImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
}

const STATIC_MOUSE = { x: 0, y: 0 };

const skinTones = [
  '#F7DEC8', '#EAD3C1', '#E2B89A', '#D1997A',
  '#B88062', '#9A674C', '#784A32', '#52301F',
];

const eyeColors = [
  { label: 'Castanho Escuro', color: '#4B2E1E' },
  { label: 'Mel', color: '#8D5524' },
  { label: 'Avelã', color: '#7D6A3B' },
  { label: 'Verde', color: '#3E7B4F' },
  { label: 'Azul Claro', color: '#4C93C4' },
  { label: 'Azul Escuro', color: '#274C77' },
  { label: 'Cinza', color: '#6F7D85' },
  { label: 'Violeta', color: '#6E56A0' },
];

const hairColors = [
  { label: 'Preto', color: '#1F1A18' },
  { label: 'Castanho Escuro', color: '#432B21' },
  { label: 'Castanho', color: '#5D3A2A' },
  { label: 'Castanho Claro', color: '#8A5E3B' },
  { label: 'Loiro', color: '#C9A15B' },
  { label: 'Ruivo', color: '#A34328' },
  { label: 'Grisalho', color: '#8E9299' },
  { label: 'Borgonha', color: '#6E2639' },
];

const lipColors = [
  { label: 'Natural Rosado', color: '#D18E79' },
  { label: 'Nude Pêssego', color: '#D8A28F' },
  { label: 'Rosa Suave', color: '#D87A88' },
  { label: 'Rosa Antigo', color: '#B76B79' },
  { label: 'Coral', color: '#DC7263' },
  { label: 'Terracota', color: '#B56351' },
  { label: 'Vermelho Clássico', color: '#B8293D' },
  { label: 'Cereja', color: '#9E223A' },
  { label: 'Vinho', color: '#6E1F32' },
  { label: 'Malva', color: '#9D6172' },
  { label: 'Marrom Nude', color: '#9C6456' },
  { label: 'Natural Escuro', color: '#8A564A' },
];

const shirtColors = [
  { label: 'Verde Sálvia', color: '#8A9A8A' },
  { label: 'Preto Clássico', color: '#23272F' },
  { label: 'Preto Gótico', color: '#16181F' },
  { label: 'Roxo Ameixa', color: '#4A1E4D' },
  { label: 'Carmesim Punk', color: '#8F1D2C' },
  { label: 'Creme Floral', color: '#F3EAE0' },
  { label: 'Rosa Blush', color: '#D995A8' },
  { label: 'Lavanda', color: '#9A7DB8' },
  { label: 'Azul Marinho', color: '#1E3A5F' },
  { label: 'Azul Petróleo', color: '#3C5A6B' },
  { label: 'Azul Jeans', color: '#476C9B' },
  { label: 'Off-White', color: '#E8ECEF' },
  { label: 'Bege Areia', color: '#C8B49A' },
  { label: 'Terracota', color: '#B55D47' },
  { label: 'Bordô', color: '#6E2334' },
  { label: 'Rosa Antigo', color: '#B67280' },
  { label: 'Verde Esmeralda', color: '#286452' },
  { label: 'Cinza Grafite', color: '#4B5563' },
];

const shirtSecondaryColors = [
  { label: 'Branco Neve', color: '#F1F5F9' },
  { label: 'Creme', color: '#F4EBD9' },
  { label: 'Preto', color: '#1F242C' },
  { label: 'Cinza Claro', color: '#CBD5E1' },
  { label: 'Vinho', color: '#7A1F31' },
  { label: 'Azul Marinho', color: '#1E3A5F' },
  { label: 'Dourado', color: '#C99A3E' },
  { label: 'Verde Musgo', color: '#4D6B53' },
  { label: 'Rosa Suave', color: '#D89AA8' },
  { label: 'Caramelo', color: '#A36B42' },
];

const clothingStyleOptions: {
  value: ClothingStyle;
  label: string;
  hint: string;
  genderGroup: 'male' | 'female' | 'unisex';
}[] = [
  { value: 'tshirt', label: 'Camiseta', hint: 'Básica manga curta com gola redonda', genderGroup: 'unisex' },
  { value: 'polo', label: 'Camisa Polo', hint: 'Gola dobrada com carcela e botões', genderGroup: 'male' },
  { value: 'dress-shirt', label: 'Camisa Social', hint: 'Manga longa com gola e botões frontais', genderGroup: 'male' },
  { value: 'suit-tie', label: 'Terno e Gravata', hint: 'Paletó formal, camisa branca e gravata', genderGroup: 'male' },
  { value: 'jacket', label: 'Jaqueta', hint: 'Jaqueta aberta com bolsos e camiseta interna', genderGroup: 'male' },
  { value: 'track-jacket', label: 'Jaqueta Esportiva', hint: 'Agasalho esportivo com zíper frontal e gola alta', genderGroup: 'unisex' },
  { value: 'hoodie', label: 'Moletom', hint: 'Capuz, cordões e bolso canguru', genderGroup: 'unisex' },
  { value: 'sport-tee', label: 'Dry-Fit Esportiva', hint: 'Camiseta esportiva leve com recortes anatômicos', genderGroup: 'unisex' },
  { value: 'tank-top', label: 'Regata', hint: 'Sem mangas com alças e ombros à mostra', genderGroup: 'unisex' },
  { value: 'turtleneck', label: 'Gola Alta', hint: 'Suéter aconchegante de manga longa', genderGroup: 'unisex' },
  { value: 'blazer', label: 'Blazer', hint: 'Blazer estruturado com blusa interna', genderGroup: 'unisex' },
  { value: 'vneck', label: 'Gola V', hint: 'Manga curta com decote em V e cinto', genderGroup: 'unisex' },
  { value: 'cardigan', label: 'Cardigã', hint: 'Casaco aberto com botões e blusa interna', genderGroup: 'female' },
  { value: 'plunge-blouse', label: 'Decote Profundo', hint: 'Blusa transpassada com decote V profundo', genderGroup: 'female' },
  { value: 'sweetheart-top', label: 'Blusa Coração', hint: 'Decote coração estruturado com alças finas', genderGroup: 'female' },
  { value: 'sport-top', label: 'Top Esportivo', hint: 'Top fitness com faixa elástica e cintura à mostra (combina com legging)', genderGroup: 'female' },
  { value: 'off-shoulder', label: 'Ombro a Ombro', hint: 'Decote cigana com ombros livres', genderGroup: 'female' },
  { value: 'floral-dress', label: 'Vestido Florido', hint: 'Vestido evasê florido de boutique com laço na cintura', genderGroup: 'female' },
  { value: 'dark-goth-dress', label: 'Vestido Dark', hint: 'Vestido gótico de boutique com renda, espartilho e gargantilha', genderGroup: 'female' },
  { value: 'punk-newwave-dress', label: 'Punk New Wave', hint: 'Vestido assimétrico com zíper, tachas, correntes e meia arrastão', genderGroup: 'female' },
];

const bottomStyleOptions: { value: BottomStyle; label: string; hint: string }[] = [
  { value: 'auto', label: 'Automático', hint: 'Escolhe a calça ideal para a peça de cima' },
  { value: 'jeans', label: 'Calça Jeans', hint: 'Jeans autêntico com costuras aparentes, bolsos, rebites e lavagem' },
  { value: 'tailored', label: 'Calça Social', hint: 'Calça de alfaiataria com vinco alinhado' },
  { value: 'legging', label: 'Legging', hint: 'Legging fitness cintura alta ajustada ao corpo' },
  { value: 'sport-shorts', label: 'Shorts Esportivo', hint: 'Shorts de treino confortável com faixa lateral' },
];

const footwearStyleOptions: { value: FootwearStyle; label: string; hint: string }[] = [
  { value: 'auto', label: 'Automático', hint: 'Combina o calçado automaticamente com o look' },
  { value: 'sneakers', label: 'Tênis', hint: 'Tênis esportivo / casual apoiado no chão' },
  { value: 'boots', label: 'Bota / Coturno', hint: 'Bota estruturada com solado tratorado' },
  { value: 'classic', label: 'Clássico', hint: 'Sapato social / sapatilha elegante' },
  { value: 'barefoot', label: 'Descalço', hint: 'Pés descalços naturais apoiados no chão' },
];

const denimWashPresets = [
  { label: 'Jeans Clássico', color: '#3B5F8A' },
  { label: 'Jeans Escuro', color: '#243B5C' },
  { label: 'Jeans Claro', color: '#678CB8' },
  { label: 'Jeans Preto', color: '#1C2029' },
];

const pantsColors = [
  { label: 'Jeans Clássico', color: '#3B5F8A' },
  { label: 'Jeans Escuro', color: '#243B5C' },
  { label: 'Jeans Claro', color: '#678CB8' },
  { label: 'Jeans Preto', color: '#1C2029' },
  { label: 'Preto Legging', color: '#1B1F2A' },
  { label: 'Grafite', color: '#334155' },
  { label: 'Vinho Fitness', color: '#5E2034' },
  { label: 'Verde Militar', color: '#32483E' },
  { label: 'Azul Marinho', color: '#1C2A44' },
  { label: 'Bege Alfaiataria', color: '#9F8E7B' },
  { label: 'Roxo Ameixa', color: '#3E2448' },
  { label: 'Marrom Café', color: '#453128' },
];

const legPoseOptions: { value: LegPose; label: string; hint: string }[] = [
  { value: 'natural', label: 'Natural', hint: 'Pés firmes no chão acompanhando a postura' },
  { value: 'weight-shift-auto', label: 'Alternar Peso (Esq/Dir)', hint: 'Solta o peso em uma perna e depois na outra naturalmente' },
  { value: 'weight-left', label: 'Peso na Perna Esq.', hint: 'Descanso soltando o peso na perna esquerda com direita relaxada' },
  { value: 'weight-right', label: 'Peso na Perna Dir.', hint: 'Descanso soltando o peso na perna direita com esquerda relaxada' },
  { value: 'relaxed-open', label: 'Afastadas (Descanso)', hint: 'Pernas levemente abertas com joelhos soltos em descanso confortável' },
  { value: 'contrapposto', label: 'Contrapposto', hint: 'Peso apoiado em uma perna com quadril leve' },
  { value: 'crossed-ankle', label: 'Tornozelo Cruzado', hint: 'Uma perna cruzada à frente com elegância' },
  { value: 'wide-stance', label: 'Base Aberta', hint: 'Postura firme e confiante com pernas afastadas' },
  { value: 'step-forward', label: 'Passo à Frente', hint: 'Um pé projetado levemente à frente no chão' },
  { value: 'heel-pop', label: 'Ponta do Pé', hint: 'Calcanhar suavemente elevado com apoio na ponta' },
];

const clothingPatternOptions: { value: ClothingPattern; label: string }[] = [
  { value: 'solid', label: 'Liso' },
  { value: 'floral', label: 'Floral' },
  { value: 'floral-dark', label: 'Floral Dark' },
  { value: 'lace-goth', label: 'Renda Dark' },
  { value: 'punk-tartan', label: 'Tartan Punk' },
  { value: 'stripes-h', label: 'Listras Horiz.' },
  { value: 'stripes-v', label: 'Listras Vert.' },
  { value: 'plaid', label: 'Xadrez' },
  { value: 'dots', label: 'Poá' },
  { value: 'knit', label: 'Tricô' },
];

const boutiqueLookPresets: {
  label: string;
  genderGroup: 'male' | 'female' | 'unisex';
  clothingStyle: ClothingStyle;
  bottomStyle?: BottomStyle;
  footwearStyle?: FootwearStyle;
  pantsColor?: string;
  shirtColor: string;
  shirtSecondaryColor: string;
  clothingPattern: ClothingPattern;
  clothingAccessory: ClothingAccessory;
  framing: 'full' | 'waist' | 'thighs';
}[] = [
  {
    label: 'Casual Jeans',
    genderGroup: 'male',
    clothingStyle: 'tshirt',
    bottomStyle: 'jeans',
    footwearStyle: 'sneakers',
    pantsColor: '#3B5F8A',
    shirtColor: '#23272F',
    shirtSecondaryColor: '#E8ECEF',
    clothingPattern: 'solid',
    clothingAccessory: 'none',
    framing: 'full',
  },
  {
    label: 'Jaqueta & Jeans',
    genderGroup: 'male',
    clothingStyle: 'jacket',
    bottomStyle: 'jeans',
    footwearStyle: 'boots',
    pantsColor: '#243B5C',
    shirtColor: '#1E3A5F',
    shirtSecondaryColor: '#E8ECEF',
    clothingPattern: 'solid',
    clothingAccessory: 'none',
    framing: 'full',
  },
  {
    label: 'Polo & Jeans',
    genderGroup: 'male',
    clothingStyle: 'polo',
    bottomStyle: 'jeans',
    footwearStyle: 'sneakers',
    pantsColor: '#3B5F8A',
    shirtColor: '#286452',
    shirtSecondaryColor: '#F1F5F9',
    clothingPattern: 'solid',
    clothingAccessory: 'none',
    framing: 'full',
  },
  {
    label: 'Executivo Social',
    genderGroup: 'male',
    clothingStyle: 'suit-tie',
    bottomStyle: 'tailored',
    footwearStyle: 'classic',
    pantsColor: '#1C2A44',
    shirtColor: '#1E3A5F',
    shirtSecondaryColor: '#7A1F31',
    clothingPattern: 'solid',
    clothingAccessory: 'none',
    framing: 'full',
  },
  {
    label: 'Academia Regata',
    genderGroup: 'male',
    clothingStyle: 'tank-top',
    bottomStyle: 'sport-shorts',
    footwearStyle: 'sneakers',
    pantsColor: '#1B1F2A',
    shirtColor: '#23272F',
    shirtSecondaryColor: '#CBD5E1',
    clothingPattern: 'solid',
    clothingAccessory: 'none',
    framing: 'full',
  },
  {
    label: 'Casual Jeans Fem.',
    genderGroup: 'female',
    clothingStyle: 'vneck',
    bottomStyle: 'jeans',
    footwearStyle: 'sneakers',
    pantsColor: '#3B5F8A',
    shirtColor: '#F3EAE0',
    shirtSecondaryColor: '#C99A3E',
    clothingPattern: 'solid',
    clothingAccessory: 'necklace-gold',
    framing: 'full',
  },
  {
    label: 'Fitness Legging',
    genderGroup: 'female',
    clothingStyle: 'sport-top',
    bottomStyle: 'legging',
    footwearStyle: 'sneakers',
    pantsColor: '#1B1F2A',
    shirtColor: '#286452',
    shirtSecondaryColor: '#F1F5F9',
    clothingPattern: 'solid',
    clothingAccessory: 'none',
    framing: 'full',
  },
  {
    label: 'Treino Dry-Fit',
    genderGroup: 'unisex',
    clothingStyle: 'sport-tee',
    bottomStyle: 'sport-shorts',
    footwearStyle: 'sneakers',
    pantsColor: '#1E293B',
    shirtColor: '#3C5A6B',
    shirtSecondaryColor: '#E8ECEF',
    clothingPattern: 'solid',
    clothingAccessory: 'none',
    framing: 'full',
  },
  {
    label: 'Floral Boutique',
    genderGroup: 'female',
    clothingStyle: 'floral-dress',
    footwearStyle: 'classic',
    shirtColor: '#F3EAE0',
    shirtSecondaryColor: '#D89AA8',
    clothingPattern: 'floral',
    clothingAccessory: 'necklace-gold',
    framing: 'full',
  },
  {
    label: 'Floral Noturno',
    genderGroup: 'female',
    clothingStyle: 'floral-dress',
    footwearStyle: 'classic',
    shirtColor: '#23272F',
    shirtSecondaryColor: '#D89AA8',
    clothingPattern: 'floral-dark',
    clothingAccessory: 'necklace-silver',
    framing: 'full',
  },
  {
    label: 'Dark Gótico',
    genderGroup: 'female',
    clothingStyle: 'dark-goth-dress',
    footwearStyle: 'boots',
    shirtColor: '#16181F',
    shirtSecondaryColor: '#7A1F31',
    clothingPattern: 'lace-goth',
    clothingAccessory: 'none',
    framing: 'full',
  },
  {
    label: 'Punk New Wave',
    genderGroup: 'female',
    clothingStyle: 'punk-newwave-dress',
    footwearStyle: 'boots',
    shirtColor: '#8F1D2C',
    shirtSecondaryColor: '#1F242C',
    clothingPattern: 'punk-tartan',
    clothingAccessory: 'choker',
    framing: 'full',
  },
  {
    label: 'Decote Elegante',
    genderGroup: 'female',
    clothingStyle: 'plunge-blouse',
    bottomStyle: 'tailored',
    footwearStyle: 'classic',
    pantsColor: '#1B1F2A',
    shirtColor: '#6E2334',
    shirtSecondaryColor: '#C99A3E',
    clothingPattern: 'solid',
    clothingAccessory: 'necklace-gold',
    framing: 'full',
  },
];

const clothingAccessoryOptions: { value: ClothingAccessory; label: string }[] = [
  { value: 'none', label: 'Nenhum' },
  { value: 'necklace-gold', label: 'Colar Ouro' },
  { value: 'necklace-silver', label: 'Colar Prata' },
  { value: 'necklace-pearl', label: 'Pérolas' },
  { value: 'choker', label: 'Gargantilha' },
  { value: 'scarf', label: 'Cachecol' },
];

const femaleBodyTypeOptions: {
  value: BodyType;
  label: string;
  hint: string;
}[] = [
  {
    value: 'sculptural',
    label: 'Escultural',
    hint: 'Ampulheta definida, busto esculpido, clavículas delicadas e cintura fina',
  },
  {
    value: 'curvy',
    label: 'Curvilíneo',
    hint: 'Busto generoso, curvas marcantes e quadris amplos',
  },
  {
    value: 'slim',
    label: 'Esguio',
    hint: 'Silhueta delicada, ombros finos e cintura esbelta',
  },
  {
    value: 'athletic',
    label: 'Atlético',
    hint: 'Ombros tonificados, busto firme e cintura definida',
  },
  {
    value: 'balanced',
    label: 'Natural',
    hint: 'Proporções clássicas, curvas suaves e equilibradas',
  },
  {
    value: 'broad',
    label: 'Cheio / Plus',
    hint: 'Silhueta cheia, busto amplo e curvas acolhedoras',
  },
];

const maleBodyTypeOptions: {
  value: BodyType;
  label: string;
  hint: string;
}[] = [
  {
    value: 'balanced',
    label: 'Clássico',
    hint: 'Ombros naturais, peitoral equilibrado e cintura proporcional',
  },
  {
    value: 'athletic',
    label: 'Atlético',
    hint: 'Ombros fortes, braços definidos e cintura seca',
  },
  {
    value: 'sculptural',
    label: 'Definido (V)',
    hint: 'Ombros largos em V, peitoral marcado e abdômen afinado',
  },
  {
    value: 'muscular',
    label: 'Musculoso',
    hint: 'Deltoides volumosos, trapézio alto, peitoral cheio e braços fortes',
  },
  {
    value: 'slim',
    label: 'Esguio',
    hint: 'Corpo magro, ombros estreitos e clavículas marcadas',
  },
  {
    value: 'broad',
    label: 'Robusto',
    hint: 'Ombros bem largos, tronco firme e porte imponente',
  },
];

const bodyPoseOptions: {
  value: BodyPose;
  label: string;
  hint: string;
}[] = [
  {
    value: 'relaxed',
    label: 'Natural (Auto)',
    hint: 'Alterna suavemente entre poses naturais em descanso (mãos nos bolsos, coxas, cintura, unidas e relaxada)',
  },
  {
    value: 'hands-in-pockets',
    label: 'Mãos nos Bolsos',
    hint: 'Ambas as mãos descansando nos bolsos com volume natural sob o tecido',
  },
  {
    value: 'hand-in-pocket-right',
    label: 'Mão no Bolso (Dir.)',
    hint: 'Mão direita relaxada no bolso com relevo sutil na região da mão',
  },
  {
    value: 'hand-in-pocket-left',
    label: 'Mão no Bolso (Esq.)',
    hint: 'Mão esquerda relaxada no bolso com relevo sutil na região da mão',
  },
  {
    value: 'hands-on-thighs',
    label: 'Mãos nas Coxas',
    hint: 'Ambas as mãos apoiadas naturalmente sobre as coxas em descanso',
  },
  {
    value: 'hand-on-thigh-right',
    label: 'Mão na Coxa (Dir.)',
    hint: 'Mão direita apoiada suavemente na coxa com postura relaxada',
  },
  {
    value: 'hand-on-thigh-left',
    label: 'Mão na Coxa (Esq.)',
    hint: 'Mão esquerda apoiada suavemente na coxa com postura relaxada',
  },
  {
    value: 'hip-and-thigh',
    label: 'Cintura e Coxa',
    hint: 'Uma mão na cintura e a outra repousando suavemente na coxa',
  },
  {
    value: 'hand-on-hip',
    label: 'Cintura (Dir.)',
    hint: 'Postura confiante com a mão direita apoiada na cintura',
  },
  {
    value: 'hand-on-hip-left',
    label: 'Cintura (Esq.)',
    hint: 'Postura natural com a mão esquerda apoiada na cintura',
  },
  {
    value: 'both-hands-hips',
    label: 'Mãos na Cintura',
    hint: 'Ambas as mãos apoiadas com leveza na cintura',
  },
  {
    value: 'hands-clasped',
    label: 'Mãos Unidas',
    hint: 'Mãos repousadas suavemente à frente da cintura',
  },
  {
    value: 'contrapposto',
    label: 'Elegante',
    hint: 'Ombros angulados com postura solta e harmônica',
  },
  {
    value: 'crossed-arms',
    label: 'Braços Cruzados',
    hint: 'Braços cruzados na altura do peito com ombros firmes',
  },
  {
    value: 'three-quarter-left',
    label: '3/4 Esquerda',
    hint: 'Ombros e tronco girados suavemente para a esquerda',
  },
  {
    value: 'three-quarter-right',
    label: '3/4 Direita',
    hint: 'Ombros e tronco girados suavemente para a direita',
  },
];

const femalePreset: AvatarConfig = SOFIA_PRESET_CONFIG;

const malePreset: AvatarConfig = {
  gender: 'male',
  voice: 'Puck',
  skinColor: '#C48E70',
  hairColor: '#3a2d27',
  irisColor: '#634e34',
  shirtColor: '#3c5a6b',
  shirtSecondaryColor: '#E2E8F0',
  bodyType: 'athletic',
  bustSize: 0.15,
  bustSeparation: 0.15,
  avatarHeight: 1.05,
  shoulderWidth: 0.15,
  armMuscularity: 0.2,
  trapeziusSize: 0.15,
  bodyPose: 'relaxed',
  bodyRotation: 0,
  clothingStyle: 'jacket',
  bottomStyle: 'jeans',
  pantsColor: '#243B5C',
  clothingPattern: 'solid',
  clothingAccessory: 'none',
  lipColor: '#a56e5f',
  hairStyle: 'fade-short',
  faceShape: 'square',
  eyeShape: 'narrow',
  eyebrowShape: 'bold-male',
  noseShape: 'defined',
  earShape: 'natural',
  earSize: 'medium',
  earAngle: 0,
  earringStyle: 'none',
  jawDefinition: 0.72,
  mouthShape: 'neutral',
  facialHairStyle: 'none',
  hasEyelashes: false,
  eyelashStyle: 'none',
  neckShadowOpacity: 0.56,
  faceShadingIntensity: 0.72,
  expressionLinesIntensity: 0.4,
  eyeLinesIntensity: 0.4,
  mouthLinesIntensity: 0.4,
  glabellaCreaseStyle: 'double',
  foreheadLinesIntensity: 0.45,
  lightDirection: 'left',
  cheekboneFullness: 0,
  chinSize: 0,
  mouthSize: 0,
  lipFullness: 0,
  nostrilWidth: 0,
  microExpressionsEnabled: true,
  microExpressionsIntensity: 0.65,
  handGesturesEnabled: true,
  handGesturesIntensity: 0.72,
  emotionalTone: 0.45,
  skinTexture: 'smooth',
  skinTextureIntensity: 0.6,
  beautyMarks: 'none',
  toothGap: 0,
};

const voices: { value: Voice; label: string; gender: 'male' | 'female' }[] = [
  { value: 'Zephyr', label: 'Zephyr (Feminina)', gender: 'female' },
  { value: 'Kore', label: 'Kore (Feminina)', gender: 'female' },
  { value: 'Puck', label: 'Puck (Masculina)', gender: 'male' },
  { value: 'Charon', label: 'Charon (Masculina)', gender: 'male' },
  { value: 'Fenrir', label: 'Fenrir (Masculina)', gender: 'male' },
];

const faceShapeOptions: { value: FaceShape; label: string }[] = [
  { value: 'delicate-oval', label: 'Oval Delicado' },
  { value: 'soft-v', label: 'Fino Suave' },
  { value: 'pear', label: 'Pera Suave' },
  { value: 'oval', label: 'Oval Clássico' },
  { value: 'heart', label: 'Coração' },
  { value: 'round', label: 'Redondo' },
  { value: 'diamond', label: 'Diamante' },
  { value: 'square', label: 'Quadrado' },
];

const eyeShapeOptions: { value: EyeShape; label: string }[] = [
  { value: 'almond', label: 'Amendoados' },
  { value: 'round', label: 'Redondos' },
  { value: 'cat', label: 'Gatinho' },
  { value: 'wide', label: 'Grandes' },
  { value: 'narrow', label: 'Estreitos' },
  { value: 'hooded', label: 'Suaves' },
];

const eyebrowOptions: { value: EyebrowShape; label: string }[] = [
  { value: 'bold-male', label: 'Grossa Masc.' },
  { value: 'thick', label: 'Cheias' },
  { value: 'straight', label: 'Retas' },
  { value: 'arched', label: 'Arqueadas' },
  { value: 'soft-angled', label: 'Anguladas' },
  { value: 'rounded', label: 'Arredondadas' },
  { value: 'thin', label: 'Finas' },
];

const noseOptions: { value: NoseShape; label: string }[] = [
  { value: 'delicate', label: 'Delicado' },
  { value: 'button', label: 'Botão' },
  { value: 'upturned', label: 'Empinado' },
  { value: 'straight', label: 'Reto' },
  { value: 'greek', label: 'Grego' },
  { value: 'italian', label: 'Italiano' },
  { value: 'german', label: 'Alemão' },
  { value: 'latin', label: 'Latino' },
  { value: 'latin-american', label: 'Latino-Amer.' },
  { value: 'afro', label: 'Black / Afro' },
  { value: 'wide', label: 'Largo' },
  { value: 'broad-flared', label: 'Narinas Abertas' },
  { value: 'nubian', label: 'Núbio Largo' },
  { value: 'wide-flat', label: 'Largo Baixo' },
  { value: 'aquiline', label: 'Fino Alongado' },
  { value: 'defined', label: 'Marcante' },
];

const earShapeOptions: { value: EarShape; label: string }[] = [
  { value: 'natural', label: 'Natural' },
  { value: 'round', label: 'Arredondada' },
  { value: 'slightly-pointed', label: 'Lev. Pontuda' },
  { value: 'pointed', label: 'Pontuda' },
];

const earSizeOptions: { value: EarSize; label: string }[] = [
  { value: 'small', label: 'Pequena' },
  { value: 'medium', label: 'Média' },
  { value: 'large', label: 'Grande' },
];

const earringStyleOptions: { value: EarringStyle; label: string }[] = [
  { value: 'none', label: 'Sem Brinco' },
  { value: 'stud-gold', label: 'Ponto Ouro' },
  { value: 'stud-silver', label: 'Ponto Prata' },
  { value: 'pearl', label: 'Pérola' },
  { value: 'small-hoop', label: 'Argola Peq.' },
  { value: 'large-hoop', label: 'Argola Grande' },
  { value: 'drop-crystal', label: 'Gota Cristal' },
  { value: 'ear-cuff', label: 'Piercing Hélice' },
  { value: 'cross-stud', label: 'Cruz Prata' },
];

const mouthOptions: { value: MouthShape; label: string }[] = [
  { value: 'neutral', label: 'Neutra' },
  { value: 'smile', label: 'Leve Sorriso' },
  { value: 'wide-smile', label: 'Sorriso Largo' },
  { value: 'full', label: 'Carnuda' },
  { value: 'cupid', label: 'Arco Marcado' },
  { value: 'heart', label: 'Coração' },
  { value: 'petite', label: 'Delicada' },
  { value: 'soft-pout', label: 'Suave Cheia' },
  { value: 'thin', label: 'Fina' },
];

const eyelashOptions: { value: EyelashStyle; label: string }[] = [
  { value: 'none', label: 'Sem Cílios' },
  { value: 'natural', label: 'Naturais' },
  { value: 'long', label: 'Longos' },
  { value: 'voluminous', label: 'Volumosos' },
];

const glabellaCreaseOptions: { value: GlabellaCreaseStyle; label: string }[] = [
  { value: 'none', label: 'Sem Vinco' },
  { value: 'single', label: 'Suave (1 Linha)' },
  { value: 'double', label: 'Duplo ("11")' },
  { value: 'deep', label: 'Marcante' },
];

const lightDirectionOptions: { value: LightDirection; label: string; hint: string }[] = [
  { value: 'left', label: 'Esquerda', hint: 'Luz à esquerda, penumbra à direita' },
  { value: 'right', label: 'Direita', hint: 'Luz à direita, penumbra à esquerda' },
  { value: 'top', label: 'Acima', hint: 'Luz zenital superior, sombras abaixo' },
  { value: 'bottom', label: 'Abaixo', hint: 'Luz inferior, penumbra superior' },
];

const skinTextureOptions: { value: SkinTexture; label: string; hint: string }[] = [
  { value: 'smooth', label: 'Lisa', hint: 'Pele uniforme e limpa' },
  { value: 'natural', label: 'Natural', hint: 'Poros sutis nas bochechas e zona T' },
  { value: 'freckles', label: 'Sardas', hint: 'Sardas naturais no nariz e bochechas' },
  { value: 'dewy', label: 'Viçosa', hint: 'Brilho hidratado e luminoso na pele' },
  { value: 'matte', label: 'Aveludada', hint: 'Acabamento matte suave sem brilho excessivo' },
  { value: 'textured', label: 'Realista', hint: 'Poros marcantes, textura dérmica e pintinhas' },
];

const beautyMarkOptions: { value: BeautyMarkStyle; label: string; hint: string }[] = [
  { value: 'none', label: 'Nenhuma', hint: 'Sem marcas ou pintas adicionais' },
  { value: 'madonna-right', label: 'Madonna (Dir.)', hint: 'Pinta clássica acima do lábio superior (lado direito)' },
  { value: 'madonna-left', label: 'Madonna (Esq.)', hint: 'Pinta clássica acima do lábio superior (lado esquerdo)' },
  { value: 'cindy-lip', label: 'Canto do Lábio', hint: 'Pinta marcante pertinho do canto superior esquerdo da boca' },
  { value: 'under-eye', label: 'Abaixo do Olho', hint: 'Pinta delicada em gota logo abaixo do canto externo do olho' },
  { value: 'cheek-lip', label: 'Boca + Bochecha', hint: 'Pinta perto da boca combinada com pinta na maçã do rosto' },
  { value: 'nose-bridge', label: 'Ponte do Nariz', hint: 'Pinta charmosa na lateral do dorso do nariz' },
  { value: 'chin-cheek', label: 'Queixo + Maçã', hint: 'Pinta delicada no queixo combinada com pinta na bochecha' },
  { value: 'dimples', label: 'Covinhas', hint: 'Covinhas naturais nas bochechas que acentuam ao sorrir' },
  { value: 'eyebrow-scar', label: 'Risco Sobrancelha', hint: 'Cicatriz sutil estilosa cortando a ponta da sobrancelha' },
  { value: 'scattered', label: 'Várias Pintas', hint: 'Pinta estilo Madonna + pintas delicadas espalhadas no rosto' },
];

const hairStyleOptions: { value: HairStyle; label: string; group?: 'male' | 'female' }[] = [
  { value: 'military-cut', label: 'Militar', group: 'male' },
  { value: 'high-fade', label: 'Fade Navalhado', group: 'male' },
  { value: 'soft-mohawk', label: 'Mohawk Soft', group: 'male' },
  { value: 'wolf-cut', label: 'Wolf Cut', group: 'male' },
  { value: 'gel-slick-back', label: 'Gel para Trás', group: 'male' },
  { value: 'fade-short', label: 'Degradê Curto', group: 'male' },
  { value: 'undercut', label: 'Undercut', group: 'male' },
  { value: 'pompadour', label: 'Topete', group: 'male' },
  { value: 'textured-crop', label: 'Texturizado', group: 'male' },
  { value: 'slick-back-man', label: 'Penteado Trás', group: 'male' },
  { value: 'curly-fade', label: 'Cacheado Degradê', group: 'male' },
  { value: 'buzz-cut', label: 'Raspado / Buzz', group: 'male' },
  { value: 'swept-back', label: 'Para Trás', group: 'male' },
  { value: 'spiky', label: 'Arrepiado', group: 'male' },
  { value: 'default', label: 'Clássico Curto', group: 'male' },
  { value: 'side-part', label: 'Dividido', group: 'female' },
  { value: 'curtain-bangs', label: 'Franja Cortina', group: 'female' },
  { value: 'side-swept', label: 'Franja Lateral', group: 'female' },
  { value: 'layered-wisps', label: 'Repicado Leve', group: 'female' },
  { value: 'long-straight', label: 'Longo Liso', group: 'female' },
  { value: 'wavy-loose', label: 'Ondulado', group: 'female' },
  { value: 'wavy-full', label: 'Volumoso', group: 'female' },
  { value: 'curly', label: 'Cacheado', group: 'female' },
  { value: 'half-up', label: 'Meio Preso', group: 'female' },
  { value: 'braids', label: 'Tranças', group: 'female' },
  { value: 'bob', label: 'Chanel', group: 'female' },
  { value: 'bangs', label: 'Franja Leve', group: 'female' },
  { value: 'ponytail', label: 'Rabo', group: 'female' },
  { value: 'bun', label: 'Coque', group: 'female' },
  { value: 'loose', label: 'Solto', group: 'female' },
  { value: 'pixie', label: 'Pixie', group: 'female' },
];

const previewSentiments: { s: Sentiment; label: string }[] = [
  { s: Sentiment.NEUTRAL, label: 'Neutro' },
  { s: Sentiment.HAPPY, label: 'Feliz' },
  { s: Sentiment.SURPRISED, label: 'Surpreso' },
  { s: Sentiment.DOUBTFUL, label: 'Dúvida' },
  { s: Sentiment.SAD, label: 'Triste' },
  { s: Sentiment.ANGRY, label: 'Bravo' },
];

// Top-level subcomponents (NEVER nested inside AvatarCustomizer so buttons never remount on render)
const ControlLabel: React.FC<{ htmlFor?: string; children: React.ReactNode }> = ({ htmlFor, children }) => (
  <label htmlFor={htmlFor} className="block text-xs font-semibold uppercase tracking-wide text-gray-300 mb-1.5">
    {children}
  </label>
);

const OptionButton: React.FC<{
  onClick: () => void;
  isActive: boolean;
  children: React.ReactNode;
}> = ({ onClick, isActive, children }) => (
  <button
    type="button"
    onClick={onClick}
    className={`py-1.5 px-2 rounded-lg text-xs transition-colors w-full truncate cursor-pointer ${
      isActive ? 'bg-cyan-600 text-white font-bold shadow' : 'bg-gray-700 hover:bg-gray-600 text-gray-200'
    }`}
  >
    {children}
  </button>
);

function normalizeConfig(cfg: AvatarConfig): AvatarConfig {
  return normalizeAvatarConfig(cfg);
}

function buildInitialGuestConfig(hostInitial: AvatarConfig): AvatarConfig {
  const ts = hostInitial.talkShowConfig;
  if (ts?.guestAvatarConfig) {
    return normalizeAvatarConfig(ts.guestAvatarConfig);
  }
  const baseGuestGender = ts?.guestGender ?? 'male';
  const basePreset = baseGuestGender === 'female' ? SOFIA_PRESET_CONFIG : LUCAS_PRESET_CONFIG;
  return normalizeAvatarConfig({
    ...basePreset,
    gender: baseGuestGender,
    voice: ts?.guestVoice ?? basePreset.voice,
    skinColor: ts?.guestSkinColor ?? basePreset.skinColor,
    hairColor: ts?.guestHairColor ?? basePreset.hairColor,
    hairStyle: ts?.guestHairStyle ?? basePreset.hairStyle,
    shirtColor: ts?.guestShirtColor ?? basePreset.shirtColor,
    clothingStyle: ts?.guestClothingStyle ?? basePreset.clothingStyle,
    personalityMode: ts?.guestPersonality ?? basePreset.personalityMode,
    personalityNote: ts?.guestPersonalityNote ?? basePreset.personalityNote,
  });
}

function stripSharedStageFields(cfg: AvatarConfig): AvatarConfig {
  const { talkShowConfig: _ts, sceneMode: _sm, chairStyle: _cs, ...rest } = cfg;
  return normalizeAvatarConfig(rest);
}

const AvatarCustomizer: React.FC<AvatarCustomizerProps> = ({
  isOpen,
  onClose,
  onSave,
  initialConfig,
  onAnalyze,
  savedModels,
  onSaveModel,
  onDeleteModel,
}) => {
  const [hostDraft, setHostDraft] = useState<AvatarConfig>(() => normalizeConfig(initialConfig));
  const [guestDraft, setGuestDraft] = useState<AvatarConfig>(() => buildInitialGuestConfig(initialConfig));
  const [editingSeat, setEditingSeat] = useState<'host' | 'guest'>('host');
  const editingSeatRef = useRef<'host' | 'guest'>('host');
  editingSeatRef.current = editingSeat;
  const hostDraftRef = useRef<AvatarConfig>(hostDraft);
  hostDraftRef.current = hostDraft;
  const rightScrollRef = useRef<HTMLDivElement | null>(null);

  const config: AvatarConfig =
    editingSeat === 'guest'
      ? {
          ...guestDraft,
          sceneMode: hostDraft.sceneMode,
          chairStyle: hostDraft.chairStyle,
          talkShowConfig: hostDraft.talkShowConfig,
        }
      : hostDraft;

  const setConfig: React.Dispatch<React.SetStateAction<AvatarConfig>> = (updater) => {
    if (editingSeatRef.current === 'host') {
      setHostDraft((prev) => (typeof updater === 'function' ? updater(prev) : updater));
      return;
    }
    setGuestDraft((prevGuest) => {
      const mergedView: AvatarConfig = {
        ...prevGuest,
        sceneMode: hostDraftRef.current.sceneMode,
        chairStyle: hostDraftRef.current.chairStyle,
        talkShowConfig: hostDraftRef.current.talkShowConfig,
      };
      const next = typeof updater === 'function' ? updater(mergedView) : updater;
      if (
        next.sceneMode !== mergedView.sceneMode ||
        next.chairStyle !== mergedView.chairStyle ||
        next.talkShowConfig !== mergedView.talkShowConfig
      ) {
        setHostDraft((prevHost) => ({
          ...prevHost,
          sceneMode: next.sceneMode,
          chairStyle: next.chairStyle,
          talkShowConfig: next.talkShowConfig,
        }));
      }
      const { sceneMode: _sm, chairStyle: _cs, talkShowConfig: _ts, ...guestOnly } = next;
      return { ...prevGuest, ...guestOnly };
    });
  };

  const [referenceImage, setReferenceImage] = useState<ReferenceImage | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string>('');
  const [previewSentiment, setPreviewSentiment] = useState<Sentiment>(Sentiment.NEUTRAL);
  const [previewHeadYaw, setPreviewHeadYaw] = useState<number | null>(null);
  const [previewHeadPitch, setPreviewHeadPitch] = useState<number | null>(null);
  const [previewBodyYaw, setPreviewBodyYaw] = useState<number | null>(null);
  const [modelName, setModelName] = useState<string>('');
  const [saveFeedback, setSaveFeedback] = useState<string>('');
  const [showPhotoTools, setShowPhotoTools] = useState(false);
  const [microTestTrigger, setMicroTestTrigger] = useState(0);
  const [handTestTrigger, setHandTestTrigger] = useState(0);
  const [exaggeratedTestTrigger, setExaggeratedTestTrigger] = useState(0);
  const [danceTestTrigger, setDanceTestTrigger] = useState(0);
  const [forcedMannerism, setForcedMannerism] = useState<{ kind: MicroExpressionKind; seq: number } | null>(null);
  const [isPreviewingTeeth, setIsPreviewingTeeth] = useState(false);
  const [showMobilePreview, setShowMobilePreview] = useState(true);
  const [previewFraming, setPreviewFraming] = useState<'full' | 'thighs' | 'waist' | 'portrait'>('full');
  const [wardrobeFilter, setWardrobeFilter] = useState<'all' | 'male' | 'female'>(() =>
    initialConfig.gender === 'male' ? 'male' : 'female'
  );
  const [dailyTalkShowTopics, setDailyTalkShowTopics] = useState<TalkShowTopicPreset[]>([]);
  const [isLoadingDailyTopics, setIsLoadingDailyTopics] = useState(false);
  const [dailyTopicsDate, setDailyTopicsDate] = useState('');
  const teethPreviewTimerRef = useRef<number | null>(null);
  const wasOpenRef = useRef(false);

  const loadDailyTalkShowTopics = async () => {
    if (isLoadingDailyTopics) return;
    setIsLoadingDailyTopics(true);
    try {
      const res = await fetch('/api/talkshow/daily-topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.topics)) {
        setDailyTalkShowTopics(data.topics);
        setDailyTopicsDate(typeof data.dateLabel === 'string' ? data.dateLabel : 'Hoje');
      }
    } catch {
      // keep existing presets
    } finally {
      setIsLoadingDailyTopics(false);
    }
  };

  const triggerDirectMannerism = (kind: MicroExpressionKind) => {
    setConfig(prev => ({
      ...prev,
      microExpressionsEnabled: true,
      microExpressionsIntensity: (prev.microExpressionsIntensity ?? 0.65) < 0.25 ? 0.65 : (prev.microExpressionsIntensity ?? 0.65),
    }));
    setForcedMannerism(prev => ({ kind, seq: (prev?.seq ?? 0) + 1 }));
  };

  const pulseTeethPreview = (durationMs = 2800) => {
    setIsPreviewingTeeth(true);
    if (teethPreviewTimerRef.current !== null) {
      window.clearTimeout(teethPreviewTimerRef.current);
    }
    teethPreviewTimerRef.current = window.setTimeout(() => {
      setIsPreviewingTeeth(false);
      teethPreviewTimerRef.current = null;
    }, durationMs);
  };

  useEffect(() => {
    return () => {
      if (teethPreviewTimerRef.current !== null) {
        window.clearTimeout(teethPreviewTimerRef.current);
      }
    };
  }, []);

  // Sync drafts only when the modal opens (never clobber active edits)
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const normalizedHost = normalizeConfig(initialConfig);
      const normalizedGuest = buildInitialGuestConfig(initialConfig);
      setHostDraft(normalizedHost);
      setGuestDraft(normalizedGuest);
      setEditingSeat('host');
      editingSeatRef.current = 'host';
      setWardrobeFilter(normalizedHost.gender === 'male' ? 'male' : 'female');
    }
    if (!isOpen && wasOpenRef.current) {
      setReferenceImage(null);
      setAnalyzeError('');
      setSaveFeedback('');
      setModelName('');
      setPreviewSentiment(Sentiment.NEUTRAL);
      setPreviewHeadYaw(null);
      setPreviewHeadPitch(null);
      setPreviewBodyYaw(null);
      setHandTestTrigger(0);
      setExaggeratedTestTrigger(0);
      setForcedMannerism(null);
      setIsPreviewingTeeth(false);
      if (teethPreviewTimerRef.current !== null) {
        window.clearTimeout(teethPreviewTimerRef.current);
        teethPreviewTimerRef.current = null;
      }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialConfig]);

  const activeTalkShowCfg: TalkShowConfig = {
    ...DEFAULT_TALK_SHOW_CONFIG,
    ...(hostDraft.talkShowConfig ?? {}),
  };
  const hostSeatName = (activeTalkShowCfg.hostName || (hostDraft.gender === 'male' ? 'Lucas' : 'Sofia')).trim();
  const guestSeatName = (activeTalkShowCfg.guestName || (guestDraft.gender === 'male' ? 'Lucas' : 'Sofia')).trim();
  const activeSeatName = editingSeat === 'guest' ? guestSeatName : hostSeatName;

  const switchEditingSeat = (seat: 'host' | 'guest', ensureTalkShow = false) => {
    setEditingSeat(seat);
    editingSeatRef.current = seat;
    const seatCfg = seat === 'guest' ? guestDraft : hostDraft;
    setWardrobeFilter(seatCfg.gender === 'male' ? 'male' : 'female');
    if ((ensureTalkShow || seat === 'guest') && hostDraft.sceneMode !== 'talk-show') {
      setHostDraft((prev) => ({
        ...prev,
        sceneMode: 'talk-show',
        chairStyle: prev.chairStyle ?? 'studio',
        talkShowConfig: {
          ...DEFAULT_TALK_SHOW_CONFIG,
          hostName: prev.gender === 'male' ? 'Lucas' : 'Sofia',
          ...(prev.talkShowConfig ?? {}),
        },
      }));
    }
  };

  const handleSwapSeats = () => {
    const prevHostClean = stripSharedStageFields(hostDraft);
    const prevGuestClean = stripSharedStageFields(guestDraft);
    const ts = {
      ...DEFAULT_TALK_SHOW_CONFIG,
      ...(hostDraft.talkShowConfig ?? {}),
    };
    setHostDraft({
      ...prevGuestClean,
      sceneMode: hostDraft.sceneMode ?? 'talk-show',
      chairStyle: hostDraft.chairStyle ?? 'studio',
      talkShowConfig: {
        ...ts,
        hostName: ts.guestName || 'Lucas',
        guestName: ts.hostName || 'Sofia',
        hostTopic: ts.guestTopic,
        guestTopic: ts.hostTopic,
        hostPersonality: prevGuestClean.personalityMode,
        hostPersonalityNote: prevGuestClean.personalityNote,
        guestPersonality: prevHostClean.personalityMode,
        guestPersonalityNote: prevHostClean.personalityNote,
        guestGender: prevHostClean.gender,
        guestVoice: prevHostClean.voice,
        guestSkinColor: prevHostClean.skinColor,
        guestHairColor: prevHostClean.hairColor,
        guestHairStyle: prevHostClean.hairStyle,
        guestShirtColor: prevHostClean.shirtColor,
        guestClothingStyle: prevHostClean.clothingStyle,
        guestAvatarConfig: prevHostClean,
      },
    });
    setGuestDraft(prevHostClean);
    setSaveFeedback('Avatar 1 e Avatar 2 invertidos (1 ↔ 2)!');
    setTimeout(() => setSaveFeedback(''), 2400);
  };

  const applyCharacterPresetToSeat = (
    presetConfig: AvatarConfig,
    defaultCharacterName: string,
    targetSeat: 'host' | 'guest' = editingSeat
  ) => {
    const clean = stripSharedStageFields(presetConfig);
    if (targetSeat === 'host') {
      setHostDraft((prev) => ({
        ...prev,
        ...clean,
        talkShowConfig: {
          ...DEFAULT_TALK_SHOW_CONFIG,
          ...(prev.talkShowConfig ?? {}),
          hostName: defaultCharacterName,
          hostPersonality: clean.personalityMode,
          hostPersonalityNote: clean.personalityNote,
          ...(clean.regionId ? { regionId: clean.regionId } : {}),
        },
      }));
    } else {
      setGuestDraft(clean);
      setHostDraft((prev) => ({
        ...prev,
        sceneMode: 'talk-show',
        talkShowConfig: {
          ...DEFAULT_TALK_SHOW_CONFIG,
          ...(prev.talkShowConfig ?? {}),
          guestName: defaultCharacterName,
          guestGender: clean.gender,
          guestVoice: clean.voice,
          guestSkinColor: clean.skinColor,
          guestHairColor: clean.hairColor,
          guestHairStyle: clean.hairStyle,
          guestShirtColor: clean.shirtColor,
          guestClothingStyle: clean.clothingStyle,
          guestAvatarConfig: clean,
          guestPersonality: clean.personalityMode,
          guestPersonalityNote: clean.personalityNote,
          ...(clean.regionId ? { regionId: clean.regionId } : {}),
        },
      }));
    }
    setWardrobeFilter(clean.gender === 'male' ? 'male' : 'female');
    setSaveFeedback(`"${defaultCharacterName}" carregado no Avatar ${targetSeat === 'host' ? '1' : '2'}!`);
    setTimeout(() => setSaveFeedback(''), 2400);
  };

  const buildFinalConfigToSave = (): AvatarConfig => {
    const cleanGuest = stripSharedStageFields(guestDraft);
    const cleanHost = normalizeConfig(hostDraft);
    const ts: TalkShowConfig = {
      ...DEFAULT_TALK_SHOW_CONFIG,
      ...(cleanHost.talkShowConfig ?? {}),
      guestGender: cleanGuest.gender,
      guestVoice: cleanGuest.voice,
      guestSkinColor: cleanGuest.skinColor,
      guestHairColor: cleanGuest.hairColor,
      guestHairStyle: cleanGuest.hairStyle,
      guestShirtColor: cleanGuest.shirtColor,
      guestClothingStyle: cleanGuest.clothingStyle,
      guestAvatarConfig: cleanGuest,
      hostPersonality: cleanHost.personalityMode ?? 'playful',
      hostPersonalityNote: cleanHost.personalityNote ?? '',
      guestPersonality: cleanGuest.personalityMode ?? 'balanced',
      guestPersonalityNote: cleanGuest.personalityNote ?? '',
    };
    return {
      ...cleanHost,
      talkShowConfig: ts,
    };
  };

  if (!isOpen) {
    return null;
  }

  const effectiveLashStyle: EyelashStyle = config.eyelashStyle ?? (config.hasEyelashes ? 'natural' : 'none');
  const effectiveNoseShape: NoseShape = config.noseShape ?? (config.gender === 'male' ? 'defined' : 'delicate');
  const effectiveEarShape: EarShape = config.earShape ?? 'natural';
  const effectiveEarSize: EarSize = config.earSize ?? 'medium';
  const effectiveEarAngle = config.earAngle ?? 0;
  const effectiveEarringStyle: EarringStyle = config.earringStyle ?? 'none';
  const effectiveJawDefinition = config.jawDefinition ?? (config.gender === 'male' ? 0.68 : 0.22);
  const effectiveFaceShading = config.faceShadingIntensity ?? 0.68;
  const effectiveExprLines = config.expressionLinesIntensity ?? 0.35;
  const effectiveEyeLines = config.eyeLinesIntensity ?? effectiveExprLines;
  const effectiveMouthLines = config.mouthLinesIntensity ?? effectiveExprLines;
  const effectiveGlabellaStyle: GlabellaCreaseStyle = config.glabellaCreaseStyle ?? 'single';
  const effectiveForeheadLines = config.foreheadLinesIntensity ?? 0.35;
  const effectiveLightDirection: LightDirection = config.lightDirection ?? 'left';
  const effectiveCheekboneFullness = config.cheekboneFullness ?? 0;
  const effectiveChinSize = config.chinSize ?? 0;
  const effectiveMouthSize = config.mouthSize ?? 0;
  const effectiveLipFullness = config.lipFullness ?? 0;
  const effectiveNostrilWidth = config.nostrilWidth ?? 0;
  const effectiveEyeSpacing = config.eyeSpacing ?? 0;
  const effectiveEyeBags = config.eyeBagsIntensity ?? 0;
  const effectiveDarkCircles = config.darkCirclesIntensity ?? 0;
  const effectiveDeepSetEyes = config.deepSetEyesIntensity ?? 0;

  const handleApplyGoldenRatio = () => {
    setConfig((prev) => {
      if (prev.gender === 'male') {
        return {
          ...prev,
          faceShape: 'square',
          eyeShape: 'almond',
          eyebrowShape: 'thick',
          noseShape: 'defined',
          earSize: 'medium',
          earAngle: 0,
          eyeSpacing: 0.08,
          cheekboneFullness: 0.22,
          chinSize: 0.08,
          jawDefinition: 0.76,
          mouthSize: 0.06,
          lipFullness: 0.04,
          nostrilWidth: 0.05,
          eyeBagsIntensity: 0,
          darkCirclesIntensity: 0,
          deepSetEyesIntensity: 0.16,
        };
      }
      return {
        ...prev,
        faceShape: 'oval',
        eyeShape: 'almond',
        eyebrowShape: 'arched',
        noseShape: 'delicate',
        earSize: 'small',
        earAngle: 0,
        eyeSpacing: 0.04,
        cheekboneFullness: 0.2,
        chinSize: -0.06,
        jawDefinition: 0.24,
        mouthSize: 0.04,
        lipFullness: 0.24,
        nostrilWidth: -0.08,
        eyeBagsIntensity: 0,
        darkCirclesIntensity: 0,
        deepSetEyesIntensity: 0.08,
      };
    });
  };
  const effectiveMicroEnabled = config.microExpressionsEnabled !== false;
  const effectiveMicroIntensity = config.microExpressionsIntensity ?? 0.65;
  const effectiveHandsEnabled = config.handGesturesEnabled !== false;
  const effectiveHandsIntensity = config.handGesturesIntensity ?? 0.72;
  const effectiveEmotionalTone = config.emotionalTone ?? 0.55;
  const effectivePersonalityMode: PersonalityMode =
    config.personalityMode ??
    (effectiveEmotionalTone >= 0.72 ? 'playful' : effectiveEmotionalTone <= 0.32 ? 'serious' : 'balanced');
  const effectiveDanceIntensity = config.danceIntensity ?? 0.6;
  const effectiveSkinTexture: SkinTexture = config.skinTexture ?? 'smooth';
  const effectiveSkinTextureIntensity = config.skinTextureIntensity ?? 0.6;
  const effectiveBeautyMarks: BeautyMarkStyle = config.beautyMarks ?? 'none';
  const effectiveToothGap = config.toothGap ?? 0;
  const effectiveBodyType: BodyType = config.bodyType ?? (config.gender === 'male' ? 'balanced' : 'sculptural');
  const effectiveAvatarHeight = resolveAvatarHeight(config);
  const effectiveBustSize = config.bustSize ?? (config.gender === 'male' ? 0 : 0.35);
  const effectiveBustSeparation = config.bustSeparation ?? 0.25;
  const effectiveShoulderWidth = config.shoulderWidth ?? 0;
  const effectiveArmMuscularity = config.armMuscularity ?? 0;
  const effectiveTrapeziusSize = config.trapeziusSize ?? 0;
  const effectiveBodyPose: BodyPose = config.bodyPose ?? 'relaxed';
  const effectiveLegPose: LegPose = config.legPose ?? 'natural';
  const effectiveBodyRotation = config.bodyRotation ?? 0;
  const effectiveHipRotation = config.hipRotation ?? 0;
  const effectiveClothingStyle: ClothingStyle = config.clothingStyle ?? 'tshirt';
  const effectiveBottomStyle: BottomStyle = config.bottomStyle ?? 'auto';
  const effectiveFootwearStyle: FootwearStyle = config.footwearStyle ?? 'auto';
  const effectivePantsColor = config.pantsColor ?? '#1B1F2A';
  const effectiveBodyShadow = config.bodyShadowIntensity ?? 0.55;
  const effectiveLightIntensity = config.lightIntensity ?? 0.78;
  const effectiveBulbX =
    config.lightBulbX ??
    (effectiveLightDirection === 'right' ? 0.78 : effectiveLightDirection === 'left' ? -0.78 : 0);
  const effectiveBulbY =
    config.lightBulbY ??
    (effectiveLightDirection === 'top' ? -0.82 : effectiveLightDirection === 'bottom' ? 0.82 : -0.2);
  const effectiveClothingPattern: ClothingPattern = config.clothingPattern ?? 'solid';
  const effectiveClothingAccessory: ClothingAccessory = config.clothingAccessory ?? 'none';
  const effectiveShirtSecondaryColor = config.shirtSecondaryColor ?? '#F1F5F9';
  const activeBodyTypeOptions = config.gender === 'male' ? maleBodyTypeOptions : femaleBodyTypeOptions;

  const secondaryColorLabel = (() => {
    switch (effectiveClothingStyle) {
      case 'suit-tie':
        return 'Cor da Gravata';
      case 'blazer':
      case 'jacket':
      case 'cardigan':
        return 'Blusa Interna / Detalhes';
      case 'hoodie':
        return 'Cordões e Forro do Capuz';
      case 'polo':
        return 'Botões e Detalhe da Gola';
      case 'floral-dress':
        return 'Laço da Cintura e Flores';
      case 'dark-goth-dress':
        return 'Renda, Espartilho e Camafeu';
      case 'punk-newwave-dress':
        return 'Tartan e Detalhes Punk';
      case 'plunge-blouse':
      case 'sweetheart-top':
        return 'Acabamento / Estampa';
      default:
        return effectiveClothingAccessory === 'scarf'
          ? 'Cor do Cachecol / Estampa'
          : 'Cor Secundária / Estampa';
    }
  })();

  const activeGesturePreviewLabel = handTestTrigger > 0
    ? GESTURE_SHOWCASE_ORDER[(handTestTrigger - 1) % GESTURE_SHOWCASE_ORDER.length]?.label
    : null;
  const activeExaggeratedPreviewLabel = exaggeratedTestTrigger > 0
    ? EXAGGERATED_EXPR_SHOWCASE_ORDER[(exaggeratedTestTrigger - 1) % EXAGGERATED_EXPR_SHOWCASE_ORDER.length]?.label
    : null;

  const getEmotionalToneLabel = (tone: number) => {
    if (tone < 0.25) return 'Muito Sério';
    if (tone < 0.42) return 'Sério';
    if (tone < 0.7) return 'Descontraído';
    if (tone < 0.88) return 'Brincalhão';
    return 'Muito Brincalhão';
  };

  const getMicroLevelLabel = (intensity: number, enabled: boolean) => {
    if (!enabled || intensity <= 0.01) return 'Desativado';
    if (intensity <= 0.35) return 'Discreto';
    if (intensity <= 0.72) return 'Natural';
    if (intensity <= 0.90) return 'Expressivo';
    return 'Marcante';
  };

  const handleToggleMicroExpressions = () => {
    setConfig(prev => {
      const nextEnabled = prev.microExpressionsEnabled === false;
      const currentInt = prev.microExpressionsIntensity ?? 0.65;
      return {
        ...prev,
        microExpressionsEnabled: nextEnabled,
        microExpressionsIntensity: nextEnabled && currentInt <= 0.05 ? 0.65 : currentInt,
      };
    });
    if (!effectiveMicroEnabled) {
      setMicroTestTrigger(t => t + 1);
    }
  };

  const handleAdjustMicroIntensity = (delta: number) => {
    setConfig(prev => {
      const base = prev.microExpressionsEnabled === false ? 0 : (prev.microExpressionsIntensity ?? 0.65);
      const next = Math.max(0, Math.min(1, Number((base + delta).toFixed(2))));
      return {
        ...prev,
        microExpressionsEnabled: next > 0.01,
        microExpressionsIntensity: next,
      };
    });
    if (delta > 0) {
      setMicroTestTrigger(t => t + 1);
    }
  };

  const handleSetMicroIntensity = (val: number, triggerPreview = false) => {
    const clamped = Math.max(0, Math.min(1, Number(val.toFixed(2))));
    setConfig(prev => ({
      ...prev,
      microExpressionsEnabled: clamped > 0.01,
      microExpressionsIntensity: clamped,
    }));
    if (triggerPreview && clamped > 0.01) {
      setMicroTestTrigger(t => t + 1);
    }
  };

  const handleToggleHandGestures = () => {
    setConfig(prev => {
      const nextEnabled = prev.handGesturesEnabled === false;
      const currentInt = prev.handGesturesIntensity ?? 0.72;
      return {
        ...prev,
        handGesturesEnabled: nextEnabled,
        handGesturesIntensity: nextEnabled && currentInt <= 0.05 ? 0.72 : currentInt,
      };
    });
    if (!effectiveHandsEnabled) {
      setHandTestTrigger(t => t + 1);
    }
  };

  const handleAdjustHandIntensity = (delta: number) => {
    setConfig(prev => {
      const base = prev.handGesturesEnabled === false ? 0 : (prev.handGesturesIntensity ?? 0.72);
      const next = Math.max(0, Math.min(1, Number((base + delta).toFixed(2))));
      return {
        ...prev,
        handGesturesEnabled: next > 0.01,
        handGesturesIntensity: next,
      };
    });
    if (delta > 0) {
      setHandTestTrigger(t => t + 1);
    }
  };

  const handleSetHandIntensity = (val: number, triggerPreview = false) => {
    const clamped = Math.max(0, Math.min(1, Number(val.toFixed(2))));
    setConfig(prev => ({
      ...prev,
      handGesturesEnabled: clamped > 0.01,
      handGesturesIntensity: clamped,
    }));
    if (triggerPreview && clamped > 0.01) {
      setHandTestTrigger(t => t + 1);
    }
  };

  const formatMorphPercent = (value: number) => {
    const pct = Math.round(value * 100);
    if (pct === 0) return 'Natural';
    return `${pct > 0 ? '+' : ''}${pct}%`;
  };

  const handleSetPreset = (preset: 'male' | 'female') => {
    setConfig(preset === 'male' ? malePreset : femalePreset);
  };

  const handleGenderChange = (gender: 'male' | 'female') => {
    setConfig(prev => {
      const currentVoiceIsMale = voices.find(v => v.value === prev.voice)?.gender === 'male';
      const newVoice = gender === 'male'
        ? (currentVoiceIsMale ? prev.voice : 'Puck')
        : (!currentVoiceIsMale ? prev.voice : 'Zephyr');
      const nextBodyType: BodyType = gender === 'male'
        ? (prev.bodyType === 'curvy' ? 'broad' : (prev.bodyType ?? 'athletic'))
        : (prev.bodyType === 'muscular' ? 'athletic' : (prev.bodyType ?? 'sculptural'));
      const maleHairSet = new Set<HairStyle>([
        'military-cut', 'high-fade', 'soft-mohawk', 'wolf-cut', 'gel-slick-back',
        'fade-short', 'undercut', 'pompadour', 'buzz-cut', 'textured-crop',
        'slick-back-man', 'curly-fade', 'swept-back', 'spiky', 'default',
      ]);
      const nextHairStyle: HairStyle = gender === 'male'
        ? (maleHairSet.has(prev.hairStyle) ? prev.hairStyle : 'high-fade')
        : (!maleHairSet.has(prev.hairStyle) ? prev.hairStyle : 'side-part');
      const nextEyebrowShape: EyebrowShape = gender === 'male'
        ? (prev.gender === 'female' && (prev.eyebrowShape === 'thin' || prev.eyebrowShape === 'arched') ? 'bold-male' : prev.eyebrowShape)
        : (prev.eyebrowShape === 'bold-male' ? 'arched' : prev.eyebrowShape);
      return {
        ...prev,
        gender,
        voice: newVoice,
        hairStyle: nextHairStyle,
        eyebrowShape: nextEyebrowShape,
        facialHairStyle: gender === 'female' ? 'none' : prev.facialHairStyle,
        jawDefinition: gender === 'male'
          ? (prev.gender === 'female' ? 0.72 : (prev.jawDefinition ?? 0.72))
          : (prev.gender === 'male' ? 0.22 : (prev.jawDefinition ?? 0.22)),
        bodyType: nextBodyType,
        bustSize: gender === 'female'
          ? (prev.gender === 'male' ? 0.35 : (prev.bustSize ?? 0.35))
          : (prev.gender === 'female' ? 0.1 : (prev.bustSize ?? 0.1)),
        bustSeparation: gender === 'female'
          ? (prev.bustSeparation ?? 0.25)
          : (prev.bustSeparation ?? 0.15),
        avatarHeight:
          gender === 'male'
            ? (prev.gender === 'female' && (prev.avatarHeight === undefined || prev.avatarHeight <= 0.99)
                ? getDefaultAvatarHeight('male')
                : (prev.avatarHeight ?? getDefaultAvatarHeight('male')))
            : (prev.gender === 'male' && (prev.avatarHeight === undefined || prev.avatarHeight >= 1.01)
                ? getDefaultAvatarHeight('female')
                : (prev.avatarHeight ?? getDefaultAvatarHeight('female'))),
      };
    });
  };

  const handleLashChange = (style: EyelashStyle) => {
    setConfig(prev => ({
      ...prev,
      eyelashStyle: style,
      hasEyelashes: style !== 'none',
    }));
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setAnalyzeError('');
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target?.result as string;
        const mimeType = dataUrl.substring(dataUrl.indexOf(':') + 1, dataUrl.indexOf(';'));
        const base64 = dataUrl.substring(dataUrl.indexOf(',') + 1);
        setReferenceImage({ dataUrl, base64, mimeType });
      };
      reader.readAsDataURL(file);
    }
  };

  const handleAnalyzeClick = async () => {
    if (!referenceImage) return;
    setIsAnalyzing(true);
    setAnalyzeError('');
    try {
      const newConfigFromAI = await onAnalyze(referenceImage.base64, referenceImage.mimeType);
      if (newConfigFromAI) {
        setConfig(prev => normalizeConfig({ ...prev, ...newConfigFromAI }));
      } else {
        setAnalyzeError('Não foi possível analisar a imagem. Tente outra foto ou ajuste manualmente.');
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSaveNamedModel = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = (modelName.trim() || activeSeatName).trim();
    if (!trimmed) return;
    onSaveModel(trimmed, stripSharedStageFields(config));
    setModelName('');
    setSaveFeedback(`Personagem "${trimmed}" gravado!`);
    setTimeout(() => setSaveFeedback(''), 2500);
  };

  const handleReset = () => {
    const baseReset =
      editingSeat === 'guest'
        ? guestDraft.gender === 'female'
          ? SOFIA_PRESET_CONFIG
          : LUCAS_PRESET_CONFIG
        : config.gender === 'male'
          ? malePreset
          : femalePreset;
    setConfig((prev) => ({
      ...stripSharedStageFields(baseReset),
      sceneMode: prev.sceneMode,
      chairStyle: prev.chairStyle,
      talkShowConfig: prev.talkShowConfig,
    }));
    setReferenceImage(null);
    setAnalyzeError('');
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-gray-800 sm:rounded-xl shadow-2xl w-full max-w-5xl h-full sm:h-[90vh] max-h-full text-white flex flex-col border-0 sm:border border-gray-700 overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Always-visible Mobile Top Header Bar so returning to home screen is always 1 tap away */}
        <div className="sm:hidden flex items-center justify-between gap-2 px-3 py-2.5 bg-gray-950/95 border-b border-gray-700 shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Voltar para a tela inicial"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 active:bg-gray-600 text-cyan-300 text-xs font-orbitron font-bold border border-gray-700 cursor-pointer"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
            Voltar
          </button>
          <span className="text-xs font-orbitron font-bold text-cyan-300 tracking-wide truncate">
            Personalizar Avatar
          </span>
          <button
            type="button"
            onClick={() => setShowMobilePreview(v => !v)}
            className="px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px] font-semibold border border-gray-700 cursor-pointer shrink-0"
          >
            {showMobilePreview ? 'Ocultar Prévia' : 'Ver Prévia'}
          </button>
        </div>

        {/* Main Split Area: Unified smooth scroll on Mobile; independent 2-column scroll on Desktop */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-y-auto sm:overflow-hidden overscroll-contain touch-pan-y">
          {/* Left / Top Column: Live Animated Preview + Saved Models + Photo Tool */}
          <div className="sm:w-[300px] lg:w-[355px] sm:shrink-0 bg-gray-900 p-3 sm:p-4 border-b sm:border-b-0 sm:border-r border-gray-700 flex flex-col gap-3 sm:overflow-y-auto">
            {/* Sticky Compact Waist-Up Preview on Mobile (always normal flow on Desktop) */}
            <div
              className={`${
                showMobilePreview ? 'flex' : 'hidden sm:flex'
              } sticky top-0 z-20 sm:static flex-col items-center justify-center bg-black rounded-xl py-1.5 px-2 sm:p-2.5 border ${
                editingSeat === 'guest' ? 'border-amber-500/50' : 'border-cyan-500/40'
              } shadow-md sm:shadow-none`}
            >
              <div className="w-full flex items-center justify-between gap-1 mb-1.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => switchEditingSeat('host')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                      editingSeat === 'host'
                        ? 'bg-cyan-600 text-white'
                        : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
                    }`}
                  >
                    1 · {hostSeatName}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchEditingSeat('guest', true)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                      editingSeat === 'guest'
                        ? 'bg-amber-600 text-white'
                        : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
                    }`}
                  >
                    2 · {guestSeatName}
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewFraming('full')}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                      previewFraming === 'full'
                        ? 'bg-cyan-600 text-white'
                        : 'bg-gray-700/80 hover:bg-gray-600 text-gray-300'
                    }`}
                  >
                    Pés
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFraming('thighs')}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                      previewFraming === 'thighs'
                        ? 'bg-cyan-600 text-white'
                        : 'bg-gray-700/80 hover:bg-gray-600 text-gray-300'
                    }`}
                  >
                    Coxas
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFraming('waist')}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                      previewFraming === 'waist'
                        ? 'bg-cyan-600 text-white'
                        : 'bg-gray-700/80 hover:bg-gray-600 text-gray-300'
                    }`}
                  >
                    Cintura
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFraming('portrait')}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                      previewFraming === 'portrait'
                        ? 'bg-cyan-600 text-white'
                        : 'bg-gray-700/80 hover:bg-gray-600 text-gray-300'
                    }`}
                  >
                    Rosto
                  </button>
                </div>
              </div>
              <div className="shrink-0 flex items-center justify-center">
                <Face
                  status={AgentStatus.IDLE}
                  sentiment={previewSentiment}
                  config={config}
                  mouseTarget={STATIC_MOUSE}
                  isCameraOn={false}
                  size={previewFraming === 'full' ? 120 : previewFraming === 'thighs' ? 148 : previewFraming === 'waist' ? 168 : 162}
                  framing={previewFraming}
                  stageMaxHeightScale={previewFraming === 'full' || previewFraming === 'thighs' ? 1.14 : undefined}
                  className="max-h-[240px] sm:max-h-[300px] w-auto"
                  headYawOverride={previewHeadYaw}
                  headPitchOverride={previewHeadPitch}
                  bodyYawOverride={previewBodyYaw}
                  microExpressionTrigger={microTestTrigger}
                  handGestureTrigger={handTestTrigger}
                  exaggeratedExprTrigger={exaggeratedTestTrigger}
                  danceTrigger={danceTestTrigger}
                  forcedMannerism={forcedMannerism}
                  showTeethPreview={isPreviewingTeeth}
                />
              </div>
            </div>

            {/* Live Expression, Pose, Lighting & Skin Quick Controls */}
            <div className="flex flex-col gap-1.5 bg-gray-800/70 rounded-xl p-2.5 sm:p-3 border border-gray-700/80 min-w-0">
              <span className="text-[11px] font-orbitron text-cyan-300 uppercase tracking-wider">
                Prévia ao Vivo — Expressões
              </span>
              <div className="grid grid-cols-3 gap-1">
                {previewSentiments.map(item => (
                  <button
                    key={item.s}
                    type="button"
                    onClick={() => setPreviewSentiment(item.s)}
                    className={`px-1.5 py-1 rounded text-[11px] transition-colors cursor-pointer ${
                      previewSentiment === item.s
                        ? 'bg-cyan-600 text-white font-semibold'
                        : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="pt-1.5 mt-0.5 border-t border-gray-700/70 space-y-2">
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-gray-300 font-medium">
                      Giro Lateral: {previewHeadYaw === null ? 'Auto' : `${previewHeadYaw > 0 ? '+' : ''}${previewHeadYaw}°`}
                    </span>
                    {previewHeadYaw !== null && (
                      <button
                        type="button"
                        onClick={() => setPreviewHeadYaw(null)}
                        className="text-cyan-400 hover:text-cyan-300 text-[10px] font-semibold cursor-pointer"
                      >
                        Automático
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    min={-45}
                    max={45}
                    step={1}
                    value={previewHeadYaw ?? 0}
                    onChange={e => setPreviewHeadYaw(Number(e.target.value))}
                    aria-label="Ângulo de giro lateral da cabeça"
                    className="w-full accent-cyan-500 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-gray-500 mt-0.5">
                    <span>-45°</span>
                    <span>0°</span>
                    <span>+45°</span>
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-gray-300 font-medium">
                      Inclinação Vertical: {previewHeadPitch === null ? 'Auto' : `${previewHeadPitch > 0 ? '+' : ''}${previewHeadPitch}°`}
                    </span>
                    {previewHeadPitch !== null && (
                      <button
                        type="button"
                        onClick={() => setPreviewHeadPitch(null)}
                        className="text-cyan-400 hover:text-cyan-300 text-[10px] font-semibold cursor-pointer"
                      >
                        Automático
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    min={-45}
                    max={45}
                    step={1}
                    value={previewHeadPitch ?? 0}
                    onChange={e => setPreviewHeadPitch(Number(e.target.value))}
                    aria-label="Ângulo de inclinação vertical da cabeça"
                    className="w-full accent-cyan-500 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-gray-500 mt-0.5">
                    <span>Baixo -45°</span>
                    <span>0°</span>
                    <span>Cima +45°</span>
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-pink-200 font-medium">
                      Girar Corpo / Ombros: {previewBodyYaw === null ? 'Auto' : `${previewBodyYaw > 0 ? '+' : ''}${previewBodyYaw}°`}
                    </span>
                    {previewBodyYaw !== null && (
                      <button
                        type="button"
                        onClick={() => setPreviewBodyYaw(null)}
                        className="text-cyan-400 hover:text-cyan-300 text-[10px] font-semibold cursor-pointer"
                      >
                        Automático
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    min={-32}
                    max={32}
                    step={1}
                    value={previewBodyYaw ?? 0}
                    onChange={e => {
                      setPreviewBodyYaw(Number(e.target.value));
                      setPreviewFraming('waist');
                    }}
                    aria-label="Ângulo de rotação do corpo e ombros na prévia"
                    className="w-full accent-pink-400 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-gray-500 mt-0.5">
                    <span>Esq. -32°</span>
                    <span>0°</span>
                    <span>Dir. +32°</span>
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-700/70">
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-cyan-200 font-semibold flex items-center gap-1.5">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-3.5 w-3.5 text-cyan-400 shrink-0"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />
                      </svg>
                      Sombreamento / Realce: {Math.round(effectiveFaceShading * 100)}%
                    </span>
                    {Math.round(effectiveFaceShading * 100) !== 68 && (
                      <button
                        type="button"
                        onClick={() => setConfig(prev => ({ ...prev, faceShadingIntensity: 0.68 }))}
                        className="text-cyan-400 hover:text-cyan-300 text-[10px] font-semibold cursor-pointer"
                      >
                        Padrão
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={effectiveFaceShading}
                    onChange={e => setConfig(prev => ({ ...prev, faceShadingIntensity: parseFloat(e.target.value) }))}
                    aria-label="Controle de sombreamento e realce da face"
                    className="w-full accent-cyan-400 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-gray-500 mt-0.5">
                    <span>Suave</span>
                    <span>Dramático</span>
                    <span>Intenso</span>
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-700/70 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-rose-200 font-semibold truncate">
                      Textura de Pele: {skinTextureOptions.find(o => o.value === effectiveSkinTexture)?.label ?? 'Lisa'}
                    </span>
                    {effectiveSkinTexture !== 'smooth' && (
                      <span className="text-[10px] text-rose-300 font-medium shrink-0">
                        {Math.round(effectiveSkinTextureIntensity * 100)}%
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {skinTextureOptions.map(opt => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setConfig(prev => ({
                          ...prev,
                          skinTexture: opt.value,
                          skinTextureIntensity: opt.value !== 'smooth' && (prev.skinTextureIntensity ?? 0) < 0.15 ? 0.6 : (prev.skinTextureIntensity ?? 0.6),
                        }))}
                        title={opt.hint}
                        className={`py-1 px-1 rounded-md text-[10px] font-semibold transition-colors cursor-pointer truncate ${
                          effectiveSkinTexture === opt.value
                            ? 'bg-rose-500 text-white shadow'
                            : 'bg-gray-700/80 hover:bg-gray-600 text-gray-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {effectiveSkinTexture !== 'smooth' && (
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={effectiveSkinTextureIntensity}
                      onChange={e => setConfig(prev => ({ ...prev, skinTextureIntensity: parseFloat(e.target.value) }))}
                      aria-label="Intensidade da textura de pele"
                      className="w-full accent-rose-400 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                    />
                  )}
                  <div className="pt-1.5 mt-1 border-t border-gray-700/50 space-y-1">
                    <span className="block text-[10px] text-rose-200/90 font-semibold truncate">
                      Marcas na Pele: {beautyMarkOptions.find(o => o.value === effectiveBeautyMarks)?.label ?? 'Nenhuma'}
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {beautyMarkOptions.map(opt => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setConfig(prev => ({ ...prev, beautyMarks: opt.value }))}
                          title={opt.hint}
                          className={`py-1 px-1 rounded-md text-[10px] font-semibold transition-colors cursor-pointer truncate ${
                            effectiveBeautyMarks === opt.value
                              ? 'bg-rose-500 text-white shadow'
                              : 'bg-gray-700/80 hover:bg-gray-600 text-gray-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-700/70">
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <span className="text-amber-200 font-semibold flex items-center gap-1.5">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-3.5 w-3.5 text-amber-400 shrink-0"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="4" />
                        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" strokeLinecap="round" />
                      </svg>
                      Orientação da Luz (Penumbra)
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {lightDirectionOptions.map(opt => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setConfig(prev => ({ ...prev, lightDirection: opt.value }))}
                        title={opt.hint}
                        className={`py-1 px-1 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                          effectiveLightDirection === opt.value
                            ? 'bg-amber-500 text-gray-950 shadow'
                            : 'bg-gray-700/80 hover:bg-gray-600 text-gray-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-700/70 space-y-1.5">
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="text-amber-300 font-semibold truncate">
                      Personalidade: {effectivePersonalityMode === 'playful' ? 'Brincalhão' : effectivePersonalityMode === 'serious' ? 'Sério' : 'Equilibrado'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setExaggeratedTestTrigger(t => t + 1)}
                      className="px-1.5 py-0.5 rounded bg-amber-600/90 hover:bg-amber-500 text-white text-[10px] font-semibold transition-colors cursor-pointer shrink-0"
                      title="Testar expressão brincalhona (morder o lábio, risada, piscadinha, bochechas infladas, bico, língua)"
                    >
                      Exagero
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { mode: 'serious' as PersonalityMode, label: 'Sério', tone: 0.14 },
                        { mode: 'balanced' as PersonalityMode, label: 'Equilibrado', tone: 0.55 },
                        { mode: 'playful' as PersonalityMode, label: 'Brincalhão', tone: 0.94 },
                      ] as const
                    ).map(item => (
                      <button
                        key={item.mode}
                        type="button"
                        onClick={() => {
                          setConfig(prev => ({
                            ...prev,
                            personalityMode: item.mode,
                            emotionalTone: item.tone,
                          }));
                          setPreviewFraming('full');
                        }}
                        className={`px-1.5 py-1 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                          effectivePersonalityMode === item.mode
                            ? item.mode === 'playful'
                              ? 'bg-amber-500 text-gray-950'
                              : item.mode === 'serious'
                                ? 'bg-slate-600 text-white'
                                : 'bg-cyan-600 text-white'
                            : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={effectiveEmotionalTone}
                    onChange={e => {
                      const val = parseFloat(e.target.value);
                      const nextMode: PersonalityMode = val >= 0.72 ? 'playful' : val <= 0.32 ? 'serious' : 'balanced';
                      setConfig(prev => ({ ...prev, emotionalTone: val, personalityMode: nextMode }));
                    }}
                    aria-label="Personalidade de sério a brincalhão"
                    className="w-full accent-amber-400 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400">
                    <span>Sério</span>
                    <span>Equilibrado</span>
                    <span>Brincalhão</span>
                  </div>
                  {activeExaggeratedPreviewLabel && (
                    <div className="text-[10px] text-amber-300/90 font-medium truncate">
                      Expressão ({((exaggeratedTestTrigger - 1) % EXAGGERATED_EXPR_SHOWCASE_ORDER.length) + 1}/{EXAGGERATED_EXPR_SHOWCASE_ORDER.length}): {activeExaggeratedPreviewLabel}
                    </div>
                  )}
                  {/* Mini-dances quick ruler slider & instant preview */}
                  <div className="pt-1.5 space-y-1 border-t border-gray-700/50">
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="text-fuchsia-300 font-semibold truncate">
                        Dancinhas: {effectiveDanceIntensity <= 0.02 ? 'Off' : `${Math.round(effectiveDanceIntensity * 100)}%`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewFraming('full');
                          if (effectiveDanceIntensity <= 0.05) {
                            setConfig(prev => ({ ...prev, danceIntensity: 0.65 }));
                          }
                          setDanceTestTrigger(t => t + 1);
                        }}
                        className="px-1.5 py-0.5 rounded bg-fuchsia-600/90 hover:bg-fuchsia-500 text-white text-[10px] font-semibold transition-colors cursor-pointer shrink-0"
                        title="Ver dancinha conforme a personalidade e o gênero do avatar"
                      >
                        Dançar
                      </button>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={effectiveDanceIntensity}
                      onChange={e =>
                        setConfig(prev => ({ ...prev, danceIntensity: parseFloat(e.target.value) }))
                      }
                      aria-label="Intensidade e frequência das dancinhas por contexto"
                      className="w-full accent-fuchsia-400 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                    />
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-700/70 space-y-1.5">
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="text-emerald-300 font-semibold truncate">
                      Trejeitos ({effectiveMicroEnabled ? `${Math.round(effectiveMicroIntensity * 100)}%` : 'Off'})
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={handleToggleMicroExpressions}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                          effectiveMicroEnabled
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                        }`}
                      >
                        {effectiveMicroEnabled ? 'Ativo' : 'Desativado'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!effectiveMicroEnabled) {
                            handleSetMicroIntensity(0.65, true);
                          } else {
                            setMicroTestTrigger(t => t + 1);
                          }
                        }}
                        className="px-1.5 py-0.5 rounded bg-cyan-600/80 hover:bg-cyan-500 text-white text-[10px] font-semibold transition-colors cursor-pointer"
                        title="Ver um trejeito agora na prévia"
                      >
                        Testar
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerDirectMannerism('lip_bite')}
                        className="px-1.5 py-0.5 rounded bg-rose-600/90 hover:bg-rose-500 text-white text-[10px] font-semibold transition-colors cursor-pointer"
                        title="Ver o trejeito mordendo o lábio agora na prévia"
                      >
                        Morder Lábio
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAdjustMicroIntensity(-0.15)}
                      disabled={!effectiveMicroEnabled || effectiveMicroIntensity <= 0.01}
                      aria-label="Diminuir trejeitos"
                      title="Diminuir intensidade dos trejeitos"
                      className="w-6 h-6 rounded bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={effectiveMicroEnabled ? effectiveMicroIntensity : 0}
                      onChange={e => handleSetMicroIntensity(parseFloat(e.target.value))}
                      aria-label="Intensidade dos trejeitos e microexpressões"
                      className="flex-1 accent-emerald-400 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => handleAdjustMicroIntensity(0.15)}
                      disabled={effectiveMicroEnabled && effectiveMicroIntensity >= 0.99}
                      aria-label="Aumentar trejeitos"
                      title="Aumentar intensidade dos trejeitos"
                      className="w-6 h-6 rounded bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-700/70 space-y-1.5">
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="text-sky-300 font-semibold truncate">
                      Mãos ({effectiveHandsEnabled ? `${Math.round(effectiveHandsIntensity * 100)}%` : 'Off'})
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={handleToggleHandGestures}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                          effectiveHandsEnabled
                            ? 'bg-sky-600 hover:bg-sky-500 text-white'
                            : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                        }`}
                      >
                        {effectiveHandsEnabled ? 'Ativo' : 'Desativado'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!effectiveHandsEnabled) {
                            handleSetHandIntensity(0.72, true);
                          } else {
                            setHandTestTrigger(t => t + 1);
                          }
                        }}
                        className="px-1.5 py-0.5 rounded bg-cyan-600/80 hover:bg-cyan-500 text-white text-[10px] font-semibold transition-colors cursor-pointer"
                        title="Testar um gesto de mão agora na prévia"
                      >
                        Gesto
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAdjustHandIntensity(-0.15)}
                      disabled={!effectiveHandsEnabled || effectiveHandsIntensity <= 0.01}
                      aria-label="Diminuir gesticulação das mãos"
                      title="Diminuir intensidade dos gestos com as mãos"
                      className="w-6 h-6 rounded bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={effectiveHandsEnabled ? effectiveHandsIntensity : 0}
                      onChange={e => handleSetHandIntensity(parseFloat(e.target.value))}
                      aria-label="Intensidade da gesticulação com as mãos"
                      className="flex-1 accent-sky-400 h-1.5 bg-gray-700 rounded-lg cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => handleAdjustHandIntensity(0.15)}
                      disabled={effectiveHandsEnabled && effectiveHandsIntensity >= 0.99}
                      aria-label="Aumentar gesticulação das mãos"
                      title="Aumentar intensidade dos gestos com as mãos"
                      className="w-6 h-6 rounded bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                  {activeGesturePreviewLabel && effectiveHandsEnabled && (
                    <div className="text-[10px] text-sky-300/90 font-medium truncate">
                      Prévia ({((handTestTrigger - 1) % GESTURE_SHOWCASE_ORDER.length) + 1}/{GESTURE_SHOWCASE_ORDER.length}): {activeGesturePreviewLabel}
                    </div>
                  )}
                </div>
              </div>
            </div>

          {/* Save & Manage Custom Models */}
          <div className="hidden sm:block bg-gray-800/70 rounded-xl p-3 border border-gray-700/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-orbitron text-cyan-300 uppercase tracking-wider">
                Personagens Salvos ({savedModels.length})
              </h3>
              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                editingSeat === 'guest' ? 'bg-amber-500/20 text-amber-300' : 'bg-cyan-500/20 text-cyan-300'
              }`}>
                Gravando Av. {editingSeat === 'host' ? '1' : '2'}
              </span>
            </div>
            <form onSubmit={handleSaveNamedModel} className="flex gap-2">
              <input
                type="text"
                value={modelName}
                onChange={e => setModelName(e.target.value)}
                placeholder={`Nome (ex: ${activeSeatName})`}
                maxLength={32}
                className="flex-1 min-w-0 bg-gray-900 border border-gray-600 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="submit"
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-3 py-1.5 rounded-lg text-xs transition-colors shrink-0 cursor-pointer"
              >
                Salvar
              </button>
            </form>
            {saveFeedback && (
              <p className="text-xs text-emerald-400 font-medium">{saveFeedback}</p>
            )}

            {savedModels.length > 0 ? (
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {savedModels.map(model => (
                  <div
                    key={model.id}
                    className="flex flex-col gap-1 bg-gray-900/85 border border-gray-700 rounded-lg px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => applyCharacterPresetToSeat(model.config, model.name, editingSeat)}
                        className="flex items-center gap-2 text-left flex-1 min-w-0 hover:text-cyan-300 transition-colors cursor-pointer"
                        title={`Carregar no Avatar ${editingSeat === 'host' ? '1' : '2'}`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-white/30 shrink-0"
                          style={{ backgroundColor: model.config.hairColor }}
                        />
                        <span
                          className="w-3 h-3 rounded-full border border-white/30 shrink-0 -ml-2.5"
                          style={{ backgroundColor: model.config.irisColor }}
                        />
                        <span className="text-xs font-semibold truncate">{model.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteModel(model.id)}
                        className="p-0.5 text-gray-400 hover:text-red-400 transition-colors cursor-pointer shrink-0"
                        title="Excluir personagem"
                        aria-label={`Excluir modelo ${model.name}`}
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          switchEditingSeat('host');
                          applyCharacterPresetToSeat(model.config, model.name, 'host');
                        }}
                        className="flex-1 py-0.5 bg-cyan-700/80 hover:bg-cyan-600 text-white rounded text-[10px] font-semibold cursor-pointer"
                      >
                        → Avatar 1
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          switchEditingSeat('guest', true);
                          applyCharacterPresetToSeat(model.config, model.name, 'guest');
                        }}
                        className="flex-1 py-0.5 bg-amber-600/85 hover:bg-amber-500 text-white rounded text-[10px] font-semibold cursor-pointer"
                      >
                        → Avatar 2
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-gray-400">
                Personalize o rosto, corpo e personalidade, dê um nome e salve para usar no Avatar 1, Avatar 2 ou Solo.
              </p>
            )}
          </div>

          {/* Collapsible Photo Analysis Section */}
          <div className="hidden sm:block bg-gray-800/70 rounded-xl p-3 border border-gray-700/80">
            <button
              type="button"
              onClick={() => setShowPhotoTools(v => !v)}
              className="w-full flex items-center justify-between text-xs font-orbitron text-gray-300 hover:text-cyan-300 uppercase tracking-wider cursor-pointer"
            >
              <span>Criar por Foto</span>
              <span>{showPhotoTools ? '−' : '+'}</span>
            </button>
            {showPhotoTools && (
              <div className="mt-3 space-y-2.5">
                <div className="w-full h-24 flex items-center justify-center bg-black/50 rounded-lg overflow-hidden">
                  {referenceImage ? (
                    <img src={referenceImage.dataUrl} alt="Referência" className="max-h-full max-w-full object-contain" />
                  ) : (
                    <p className="text-xs text-gray-500">Nenhuma foto selecionada</p>
                  )}
                </div>
                {analyzeError && <p className="text-xs text-red-400 text-center">{analyzeError}</p>}
                <div className="flex gap-2">
                  <input type="file" id="imageUpload" accept="image/*" onChange={handleFileChange} className="hidden" />
                  <label htmlFor="imageUpload" className="flex-1 cursor-pointer bg-cyan-600 hover:bg-cyan-500 text-white font-semibold py-1.5 px-3 rounded-lg transition-colors text-center text-xs">
                    Carregar Foto
                  </label>
                  <button
                    type="button"
                    onClick={handleAnalyzeClick}
                    disabled={!referenceImage || isAnalyzing}
                    className="flex-1 bg-green-600 hover:bg-green-500 disabled:bg-gray-600 disabled:cursor-not-allowed text-white font-semibold py-1.5 px-3 rounded-lg transition-colors text-xs cursor-pointer"
                  >
                    {isAnalyzing ? 'Analisando...' : 'Analisar'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right / Bottom Column: All Customization Controls */}
        <div className="sm:flex-1 flex flex-col sm:min-h-0">
          <div ref={rightScrollRef} className="p-4 sm:p-5 sm:overflow-y-auto space-y-4 sm:flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg sm:text-xl font-orbitron text-cyan-300">
                  {hostDraft.sceneMode === 'talk-show'
                    ? `Estúdio Talk Show — Editando Avatar ${editingSeat === 'host' ? '1' : '2'}`
                    : 'Personalizar Avatar & Personagens'}
                </h2>
                <p className="text-[11px] text-gray-400">
                  Escolha abaixo qual avatar editar (Sofia, Lucas ou crie novos) com físico e personalidade independentes.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleSetPreset('female')}
                  className="text-xs font-bold py-1.5 px-3 rounded-lg bg-pink-600 hover:bg-pink-500 transition-colors cursor-pointer"
                >
                  Base Feminina
                </button>
                <button
                  type="button"
                  onClick={() => handleSetPreset('male')}
                  className="text-xs font-bold py-1.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 transition-colors cursor-pointer"
                >
                  Base Masculina
                </button>
              </div>
            </div>

            {/* Dual-Avatar Seat Switcher (Avatar 1 Sofia / Host vs Avatar 2 Lucas / Guest) */}
            <div className="bg-gray-900/80 border border-gray-700/90 rounded-xl p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                  Qual Avatar Você Está Configurando Agora?
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSwapSeats}
                    className="px-2 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-600 text-[11px] font-semibold text-gray-200 cursor-pointer"
                    title="Inverter Avatar 1 com Avatar 2"
                  >
                    ⇄ Inverter (1 ↔ 2)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setHostDraft((prev) => ({
                        ...prev,
                        sceneMode: prev.sceneMode === 'talk-show' ? 'seated-chair' : 'talk-show',
                        chairStyle: prev.chairStyle ?? 'studio',
                        talkShowConfig: prev.talkShowConfig ?? DEFAULT_TALK_SHOW_CONFIG,
                      }))
                    }
                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      hostDraft.sceneMode === 'talk-show'
                        ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                        : 'bg-gray-800 hover:bg-gray-700 border-amber-500/50 text-amber-200'
                    }`}
                  >
                    {hostDraft.sceneMode === 'talk-show' ? 'Talk Show (2 Avatares): Ativo' : 'Ativar Talk Show (2 Avatares)'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => switchEditingSeat('host')}
                  className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    editingSeat === 'host'
                      ? 'bg-cyan-950/75 border-cyan-400 shadow-lg shadow-cyan-500/10'
                      : 'bg-gray-950/60 border-gray-700 hover:border-gray-500'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-7 h-7 rounded-full border-2 border-cyan-300/70 shrink-0"
                      style={{ backgroundColor: hostDraft.skinColor }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-cyan-200 truncate">
                        Avatar 1 · Esquerda ({hostSeatName})
                      </div>
                      <div className="text-[10px] text-gray-300 truncate">
                        {hostDraft.gender === 'female' ? 'Fem.' : 'Masc.'} · Voz {hostDraft.voice} ·{' '}
                        {hostDraft.personalityMode === 'playful'
                          ? 'Brincalhão'
                          : hostDraft.personalityMode === 'serious'
                            ? 'Sério'
                            : 'Equilibrado'}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                      editingSeat === 'host' ? 'bg-cyan-500 text-gray-950' : 'bg-gray-800 text-gray-400'
                    }`}
                  >
                    {editingSeat === 'host' ? 'EDITANDO' : 'Editar'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => switchEditingSeat('guest', true)}
                  className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    editingSeat === 'guest'
                      ? 'bg-amber-950/75 border-amber-400 shadow-lg shadow-amber-500/10'
                      : 'bg-gray-950/60 border-gray-700 hover:border-gray-500'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-7 h-7 rounded-full border-2 border-amber-300/70 shrink-0"
                      style={{ backgroundColor: guestDraft.skinColor }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-amber-200 truncate">
                        Avatar 2 · Direita ({guestSeatName})
                      </div>
                      <div className="text-[10px] text-gray-300 truncate">
                        {guestDraft.gender === 'female' ? 'Fem.' : 'Masc.'} · Voz {guestDraft.voice} ·{' '}
                        {guestDraft.personalityMode === 'playful'
                          ? 'Brincalhão'
                          : guestDraft.personalityMode === 'serious'
                            ? 'Sério'
                            : 'Equilibrado'}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                      editingSeat === 'guest' ? 'bg-amber-400 text-gray-950' : 'bg-gray-800 text-gray-400'
                    }`}
                  >
                    {editingSeat === 'guest' ? 'EDITANDO' : 'Editar'}
                  </span>
                </button>
              </div>

              {/* Active Character Name, Presets, Personality & Bio */}
              <div
                className={`rounded-xl p-3 border space-y-2.5 ${
                  editingSeat === 'guest'
                    ? 'bg-amber-950/20 border-amber-500/35'
                    : 'bg-cyan-950/20 border-cyan-500/35'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    Identidade &amp; Personalidade — Avatar {editingSeat === 'host' ? '1' : '2'} ({activeSeatName})
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {CHARACTER_CREATOR_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyCharacterPresetToSeat(preset.config, preset.defaultName, editingSeat)}
                        className="px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 border border-gray-600 text-[10px] font-semibold text-cyan-200 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const starter = editingSeat === 'guest' ? LUCAS_PRESET_CONFIG : SOFIA_PRESET_CONFIG;
                        applyCharacterPresetToSeat(
                          { ...starter, personalityNote: '' },
                          'Novo Personagem',
                          editingSeat
                        );
                        setModelName('');
                      }}
                      className="px-2 py-0.5 rounded bg-emerald-700/80 hover:bg-emerald-600 text-[10px] font-bold text-white cursor-pointer"
                    >
                      + Criar Novo
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-gray-300 mb-1">
                      Nome no Palco (Avatar {editingSeat === 'host' ? '1' : '2'})
                    </label>
                    <input
                      type="text"
                      maxLength={32}
                      value={editingSeat === 'host' ? activeTalkShowCfg.hostName : activeTalkShowCfg.guestName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setHostDraft((prev) => ({
                          ...prev,
                          talkShowConfig: {
                            ...DEFAULT_TALK_SHOW_CONFIG,
                            ...(prev.talkShowConfig ?? {}),
                            ...(editingSeat === 'host' ? { hostName: val } : { guestName: val }),
                          },
                        }));
                      }}
                      placeholder={editingSeat === 'host' ? 'Ex: Sofia' : 'Ex: Lucas'}
                      className="w-full bg-gray-900 border border-gray-600 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-gray-300 mb-1">
                      Personalidade Corporal &amp; na Fala
                    </label>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { mode: 'serious' as PersonalityMode, label: 'Sério', tone: 0.14 },
                          { mode: 'balanced' as PersonalityMode, label: 'Equilibrado', tone: 0.55 },
                          { mode: 'playful' as PersonalityMode, label: 'Brincalhão', tone: 0.92 },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.mode}
                          type="button"
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              personalityMode: item.mode,
                              emotionalTone: item.tone,
                            }))
                          }
                          className={`py-1.5 px-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                            effectivePersonalityMode === item.mode
                              ? item.mode === 'playful'
                                ? 'bg-amber-500 text-gray-950'
                                : item.mode === 'serious'
                                  ? 'bg-slate-500 text-white'
                                  : 'bg-cyan-600 text-white'
                              : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-gray-300 mb-1">
                    Personalidade / Jeito de Ser no Debate (Opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    value={config.personalityNote ?? ''}
                    onChange={(e) => setConfig((prev) => ({ ...prev, personalityNote: e.target.value }))}
                    placeholder="Ex: Produtor cultural da Vila Buarque, apaixonado por cinema, vinil e humor irônico"
                    className="w-full bg-gray-900 border border-gray-600 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>
            </div>

            {/* General */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <div>
                <ControlLabel>Gênero (Avatar {editingSeat === 'host' ? '1' : '2'})</ControlLabel>
                <div className="grid grid-cols-2 gap-2">
                  <OptionButton onClick={() => handleGenderChange('female')} isActive={config.gender === 'female'}>Feminino</OptionButton>
                  <OptionButton onClick={() => handleGenderChange('male')} isActive={config.gender === 'male'}>Masculino</OptionButton>
                </div>
              </div>
              <div>
                <ControlLabel htmlFor="voice-select">Voz (Avatar {editingSeat === 'host' ? '1' : '2'})</ControlLabel>
                <select
                  id="voice-select"
                  value={config.voice}
                  onChange={(e) => setConfig(prev => ({ ...prev, voice: e.target.value as Voice }))}
                  className="w-full p-2 rounded-lg bg-gray-700 border border-gray-600 text-xs text-white focus:ring-cyan-500 focus:border-cyan-500"
                >
                  {voices.filter(v => v.gender === config.gender).map(voice => (
                    <option key={voice.value} value={voice.value}>{voice.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Studio, Chair, Dual-Avatar Talk Show, Reporter & Sports Commentator */}
            <div className="space-y-3.5 bg-gray-900/65 p-3.5 rounded-xl border border-cyan-500/35">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700/80 pb-1.5">
                <h3 className="text-sm font-bold text-cyan-200">
                  Estúdio, Cadeira, Talk Show &amp; Jornalismo
                </h3>
                <span className="text-[11px] text-gray-400">
                  Sentado · 2 Avatares · Repórter · Esportes
                </span>
              </div>

              {/* Scene Mode: Standing | Seated in Chair | Dual-Avatar Talk Show */}
              <div>
                <ControlLabel>Modo de Cena</ControlLabel>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'standing', label: 'Em Pé' },
                      { id: 'seated-chair', label: 'Sentado na Cadeira' },
                      { id: 'talk-show', label: 'Talk Show (2 Avatares)' },
                    ] as Array<{ id: AvatarSceneMode; label: string }>
                  ).map((mode) => (
                    <OptionButton
                      key={mode.id}
                      onClick={() => {
                        setConfig((prev) => ({
                          ...prev,
                          sceneMode: mode.id,
                          chairStyle: prev.chairStyle ?? 'studio',
                          talkShowConfig:
                            mode.id === 'talk-show'
                              ? {
                                  ...DEFAULT_TALK_SHOW_CONFIG,
                                  hostName: prev.gender === 'male' ? 'Lucas' : 'Sofia',
                                  ...(prev.talkShowConfig ?? {}),
                                }
                              : prev.talkShowConfig,
                        }));
                        setPreviewFraming('full');
                      }}
                      isActive={(config.sceneMode ?? 'standing') === mode.id}
                    >
                      {mode.label}
                    </OptionButton>
                  ))}
                </div>
              </div>

              {/* Chair Style Selector when Seated or Talk Show */}
              {((config.sceneMode ?? 'standing') === 'seated-chair' || config.sceneMode === 'talk-show') && (
                <div className="pt-2 border-t border-gray-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <ControlLabel>Tipo de Cadeira / Bancada</ControlLabel>
                    <span className="text-[10px] text-cyan-300/90">
                      {CHAIR_STYLE_OPTIONS.find((c) => c.id === (config.chairStyle ?? 'studio'))?.hint}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {CHAIR_STYLE_OPTIONS.map((chair) => (
                      <OptionButton
                        key={chair.id}
                        onClick={() => {
                          setConfig((prev) => ({ ...prev, chairStyle: chair.id as ChairStyle }));
                          setPreviewFraming('full');
                        }}
                        isActive={(config.chairStyle ?? 'studio') === chair.id}
                      >
                        {chair.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>
              )}

              {/* Talk Show Dual-Avatar Topic & Guest Configurator */}
              {config.sceneMode === 'talk-show' && (() => {
                const ts: TalkShowConfig = {
                  ...DEFAULT_TALK_SHOW_CONFIG,
                  ...(config.talkShowConfig ?? {}),
                };
                const patchTalkShow = (patch: Partial<TalkShowConfig>) =>
                  setConfig((prev) => ({
                    ...prev,
                    talkShowConfig: {
                      ...DEFAULT_TALK_SHOW_CONFIG,
                      ...(prev.talkShowConfig ?? {}),
                      ...patch,
                    },
                  }));
                return (
                  <div className="pt-2.5 border-t border-gray-800 space-y-3">
                    {/* Stage Production Options: Posture, Studio Theme, Director Cameras, Auto-Rotate Topics */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-gray-950/60 border border-gray-800 rounded-xl p-2.5">
                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                          Postura no Palco
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          <OptionButton
                            onClick={() => patchTalkShow({ posture: 'seated' })}
                            isActive={(ts.posture ?? 'seated') === 'seated'}
                          >
                            Sentados
                          </OptionButton>
                          <OptionButton
                            onClick={() => patchTalkShow({ posture: 'standing' })}
                            isActive={ts.posture === 'standing'}
                          >
                            Em Pé
                          </OptionButton>
                        </div>
                      </div>

                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                          Câmeras &amp; Cortes TV
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          <OptionButton
                            onClick={() => patchTalkShow({ directorCamerasEnabled: true })}
                            isActive={ts.directorCamerasEnabled !== false}
                          >
                            Cortes Auto
                          </OptionButton>
                          <OptionButton
                            onClick={() => patchTalkShow({ directorCamerasEnabled: false })}
                            isActive={ts.directorCamerasEnabled === false}
                          >
                            Câmera Fixa
                          </OptionButton>
                        </div>
                      </div>

                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                          Clima do Cenário
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          <OptionButton
                            onClick={() => patchTalkShow({ studioTheme: 'late-night' })}
                            isActive={(ts.studioTheme ?? 'late-night') === 'late-night'}
                          >
                            TV Noturno
                          </OptionButton>
                          <OptionButton
                            onClick={() => patchTalkShow({ studioTheme: 'podcast-warm' })}
                            isActive={ts.studioTheme === 'podcast-warm'}
                          >
                            Podcast
                          </OptionButton>
                          <OptionButton
                            onClick={() => patchTalkShow({ studioTheme: 'arena-blue' })}
                            isActive={ts.studioTheme === 'arena-blue'}
                          >
                            Arena Azul
                          </OptionButton>
                        </div>
                      </div>

                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                          Rotação de Assuntos
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          <OptionButton
                            onClick={() => patchTalkShow({ autoRotateTopics: true })}
                            isActive={ts.autoRotateTopics !== false}
                          >
                            Rodar Pauta
                          </OptionButton>
                          <OptionButton
                            onClick={() => patchTalkShow({ autoRotateTopics: false })}
                            isActive={ts.autoRotateTopics === false}
                          >
                            Tema Único
                          </OptionButton>
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                          Telão com Imagens Dinâmicas da Pauta
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          <OptionButton
                            onClick={() => patchTalkShow({ newsImagesEnabled: true })}
                            isActive={ts.newsImagesEnabled !== false}
                          >
                            Puxar Imagens Auto
                          </OptionButton>
                          <OptionButton
                            onClick={() => patchTalkShow({ newsImagesEnabled: false })}
                            isActive={ts.newsImagesEnabled === false}
                          >
                            Ocultar Imagens
                          </OptionButton>
                        </div>
                      </div>

                      <div className="sm:col-span-2 space-y-1.5">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-300">
                          Região, Sotaque &amp; Expressões Locais
                        </span>
                        <select
                          aria-label="Região e sotaque do Talk Show"
                          value={ts.regionId ?? 'sp-paulista'}
                          onChange={(e) => patchTalkShow({ regionId: e.target.value as BrazilRegionId })}
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-gray-900 border border-gray-700 text-white focus:outline-none focus:border-amber-400"
                        >
                          <optgroup label="Brasil">
                            {BRAZIL_ONLY_REGIONS.map((reg) => (
                              <option key={reg.id} value={reg.id}>
                                {reg.label} — ({reg.expressions.slice(0, 3).join(', ')})
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Estados Unidos (América)">
                            {US_ONLY_REGIONS.map((reg) => (
                              <option key={reg.id} value={reg.id}>
                                {reg.label} — ({reg.expressions.slice(0, 3).join(', ')})
                              </option>
                            ))}
                          </optgroup>
                        </select>
                        <div className="grid grid-cols-2 gap-1.5">
                          <OptionButton
                            onClick={() => patchTalkShow({ useTrendingExpressions: true })}
                            isActive={ts.useTrendingExpressions !== false}
                          >
                            Gírias &amp; Trends em Alta: On
                          </OptionButton>
                          <OptionButton
                            onClick={() => patchTalkShow({ useTrendingExpressions: false })}
                            isActive={ts.useTrendingExpressions === false}
                          >
                            Gírias &amp; Trends em Alta: Off
                          </OptionButton>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <ControlLabel>Pauta do Talk Show (Hoje + {TALK_SHOW_PRESETS.length} Temas)</ControlLabel>
                        <button
                          type="button"
                          onClick={loadDailyTalkShowTopics}
                          disabled={isLoadingDailyTopics}
                          className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 border border-amber-500/50 text-[11px] font-semibold text-amber-200 cursor-pointer"
                        >
                          {isLoadingDailyTopics
                            ? 'Carregando Hoje...'
                            : dailyTalkShowTopics.length > 0
                              ? `Atualizar Pauta de Hoje`
                              : 'Carregar Assuntos do Dia'}
                        </button>
                      </div>

                      {dailyTalkShowTopics.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[10px] font-semibold text-amber-300">
                            Assuntos em Alta Hoje ({dailyTopicsDate || 'Atualidades'})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {dailyTalkShowTopics.map((preset) => (
                              <button
                                key={`gear-daily-${preset.label}`}
                                type="button"
                                onClick={() =>
                                  patchTalkShow({
                                    topic: preset.topic,
                                    hostTopic: preset.hostTopic,
                                    guestTopic: preset.guestTopic,
                                  })
                                }
                                className={`px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer ${
                                  ts.topic === preset.topic
                                    ? 'bg-amber-500/25 border-amber-400 text-white'
                                    : 'bg-gray-800 hover:bg-gray-700 border-amber-500/40 text-amber-200'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto pr-1">
                        {TALK_SHOW_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              patchTalkShow({
                                topic: preset.topic,
                                hostTopic: preset.hostTopic,
                                guestTopic: preset.guestTopic,
                              })
                            }
                            className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                              ts.topic === preset.topic
                                ? 'bg-cyan-500/25 border-cyan-400 text-white'
                                : 'bg-gray-800 hover:bg-gray-700 border-gray-700 text-amber-200'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-300 mb-1">
                        Tema Principal do Debate
                      </label>
                      <input
                        type="text"
                        maxLength={160}
                        value={ts.topic}
                        onChange={(e) => patchTalkShow({ topic: e.target.value })}
                        placeholder="Ex.: Inteligência Artificial no trabalho"
                        className="w-full bg-gray-800 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="bg-gray-950/60 border border-cyan-500/30 rounded-lg p-2.5 space-y-1.5">
                        <div className="text-[11px] font-bold text-cyan-300">Avatar 1 (Esquerda · Seu Avatar)</div>
                        <input
                          type="text"
                          maxLength={32}
                          value={ts.hostName}
                          onChange={(e) => patchTalkShow({ hostName: e.target.value })}
                          placeholder="Nome do Avatar 1"
                          className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-cyan-500"
                        />
                        <textarea
                          rows={2}
                          maxLength={180}
                          value={ts.hostTopic}
                          onChange={(e) => patchTalkShow({ hostTopic: e.target.value })}
                          placeholder="Assunto / ponto de vista que o Avatar 1 vai discutir"
                          className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-cyan-500 resize-none"
                        />
                      </div>

                      <div className="bg-gray-950/60 border border-amber-500/30 rounded-lg p-2.5 space-y-1.5">
                        <div className="text-[11px] font-bold text-amber-300">Avatar 2 (Direita · Convidado)</div>
                        <input
                          type="text"
                          maxLength={32}
                          value={ts.guestName}
                          onChange={(e) => patchTalkShow({ guestName: e.target.value })}
                          placeholder="Nome do Avatar 2"
                          className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-500"
                        />
                        <textarea
                          rows={2}
                          maxLength={180}
                          value={ts.guestTopic}
                          onChange={(e) => patchTalkShow({ guestTopic: e.target.value })}
                          placeholder="Assunto / ponto de vista que o Avatar 2 vai discutir"
                          className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-500 resize-none"
                        />
                      </div>
                    </div>

                    {/* Quick jump buttons to customize full look & personality of Avatar 1 or Avatar 2 */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          switchEditingSeat('host');
                          rightScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                          editingSeat === 'host'
                            ? 'bg-cyan-600 border-cyan-400 text-white'
                            : 'bg-gray-900 hover:bg-gray-800 border-cyan-500/40 text-cyan-200'
                        }`}
                      >
                        <span>Editar Físico &amp; Visual: {hostSeatName}</span>
                        <span className="text-[10px]">Avatar 1</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          switchEditingSeat('guest', true);
                          rightScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                          editingSeat === 'guest'
                            ? 'bg-amber-500 border-amber-300 text-gray-950'
                            : 'bg-gray-900 hover:bg-gray-800 border-amber-500/40 text-amber-200'
                        }`}
                      >
                        <span>Editar Físico &amp; Visual: {guestSeatName}</span>
                        <span className="text-[10px]">Avatar 2</span>
                      </button>
                    </div>

                    {/* Studio Debate Rulers: Polêmica, Surpresa, Persuasão & Falas por Assunto */}
                    {(() => {
                      const polemicVal = Math.max(0, Math.min(100, ts.polemicLevel ?? 65));
                      const unpredVal = Math.max(0, Math.min(100, ts.unpredictabilityLevel ?? 70));
                      const persuasionVal = Math.max(0, Math.min(100, ts.persuasionLevel ?? 70));
                      const originalityVal = Math.max(0, Math.min(100, ts.originalityLevel ?? 75));
                      const turnsPerTopicVal = Math.max(2, Math.min(16, Math.round(ts.turnsPerTopic ?? 8)));
                      const polemicLabel =
                        polemicVal <= 25
                          ? 'Cordial'
                          : polemicVal <= 55
                            ? 'Irônico'
                            : polemicVal <= 80
                              ? 'Deboche Afiado'
                              : 'Fogo no Parquinho';
                      const unpredLabel =
                        unpredVal <= 30
                          ? 'Previsível'
                          : unpredVal <= 65
                            ? 'Dinâmico'
                            : unpredVal <= 85
                              ? 'Imprevisível'
                              : 'Surpresa Máxima';
                      const persuasionLabel =
                        persuasionVal <= 25
                          ? 'Troca Leve'
                          : persuasionVal <= 55
                            ? 'Argumento Firme'
                            : persuasionVal <= 80
                              ? 'Tentando Convencer'
                              : 'Persuasão Máxima';
                      const originalityLabel =
                        originalityVal <= 25
                          ? 'Clássico'
                          : originalityVal <= 55
                            ? 'Criativo'
                            : originalityVal <= 80
                              ? 'Fora do Clichê'
                              : 'Zero Clichê';

                      return (
                        <div className="pt-2.5 border-t border-gray-800/90 space-y-3 bg-gray-950/60 border border-gray-800 rounded-xl p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                                Réguas do Debate (Ritmo, Persuasão &amp; Originalidade)
                              </div>
                              <div className="text-[10px] text-gray-400">
                                Regula deboche, surpresa, persuasão, originalidade fora do clichê e quantas falas cada notícia dura
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {[
                                { label: 'Mesa Educada', polemicLevel: 20, unpredictabilityLevel: 25, persuasionLevel: 40, originalityLevel: 50 },
                                { label: 'Resenha & Humor', polemicLevel: 65, unpredictabilityLevel: 72, persuasionLevel: 65, originalityLevel: 80 },
                                { label: 'Fora da Caixa', polemicLevel: 65, unpredictabilityLevel: 85, persuasionLevel: 80, originalityLevel: 100 },
                                { label: 'Duelo de Argumentos', polemicLevel: 60, unpredictabilityLevel: 65, persuasionLevel: 95, originalityLevel: 85 },
                                { label: 'Fogo no Parquinho', polemicLevel: 95, unpredictabilityLevel: 92, persuasionLevel: 95, originalityLevel: 95 },
                              ].map((mood) => (
                                <button
                                  key={mood.label}
                                  type="button"
                                  onClick={() =>
                                    patchTalkShow({
                                      polemicLevel: mood.polemicLevel,
                                      unpredictabilityLevel: mood.unpredictabilityLevel,
                                      persuasionLevel: mood.persuasionLevel,
                                      originalityLevel: mood.originalityLevel,
                                    })
                                  }
                                  className="px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 border border-gray-700 text-[10px] font-semibold text-gray-200 cursor-pointer"
                                >
                                  {mood.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Ruler 1: Polêmica & Deboche */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-gray-200">Polêmica / Deboche</span>
                              <span className="font-bold text-amber-300">
                                {polemicLabel} · {polemicVal}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={5}
                              value={polemicVal}
                              onChange={(e) => patchTalkShow({ polemicLevel: Number(e.target.value) })}
                              className="w-full accent-amber-400 cursor-pointer"
                              aria-label="Régua de Polêmica e Deboche"
                            />
                            <div className="flex items-center justify-between text-[10px] text-gray-400">
                              <span>Cordial / Diplomático</span>
                              <span>Brincalhão</span>
                              <span>Polêmica / Deboche</span>
                            </div>
                          </div>

                          {/* Ruler 2: Previsibilidade vs Surpresa */}
                          <div className="space-y-1 pt-1 border-t border-gray-800/70">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-gray-200">Previsibilidade vs. Surpresa</span>
                              <span className="font-bold text-cyan-300">
                                {unpredLabel} · {unpredVal}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={5}
                              value={unpredVal}
                              onChange={(e) => patchTalkShow({ unpredictabilityLevel: Number(e.target.value) })}
                              className="w-full accent-cyan-400 cursor-pointer"
                              aria-label="Régua de Previsibilidade e Quebra de Ritmo"
                            />
                            <div className="flex items-center justify-between text-[10px] text-gray-400">
                              <span>Previsível / Linear</span>
                              <span>Espontâneo</span>
                              <span>Imprevisível / Quebra de Ritmo</span>
                            </div>
                          </div>

                          {/* Ruler 3: Persuasão & Intensidade de Argumentos */}
                          <div className="space-y-1 pt-1 border-t border-gray-800/70">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-gray-200">Persuasão &amp; Intensidade de Argumentos</span>
                              <span className="font-bold text-rose-300">
                                {persuasionLabel} · {persuasionVal}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={5}
                              value={persuasionVal}
                              onChange={(e) => patchTalkShow({ persuasionLevel: Number(e.target.value) })}
                              className="w-full accent-rose-400 cursor-pointer"
                              aria-label="Régua de Persuasão e Intensidade de Argumentos"
                            />
                            <div className="flex items-center justify-between text-[10px] text-gray-400">
                              <span>Troca Solta</span>
                              <span>Argumento Firme</span>
                              <span>Convencer o Colega!</span>
                            </div>
                          </div>

                          {/* Ruler 4: Índice de Originalidade (Fora do Clichê) */}
                          <div className="space-y-1 pt-1 border-t border-gray-800/70">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-gray-200">Índice de Originalidade (Fora do Clichê)</span>
                              <span className="font-bold text-violet-300">
                                {originalityLabel} · {originalityVal}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={5}
                              value={originalityVal}
                              onChange={(e) => patchTalkShow({ originalityLevel: Number(e.target.value) })}
                              className="w-full accent-violet-400 cursor-pointer"
                              aria-label="Índice de originalidade e fuga de clichês"
                            />
                            <div className="flex items-center justify-between text-[10px] text-gray-400">
                              <span>Clássico</span>
                              <span>Criativo</span>
                              <span>Zero Clichê / Fora da Caixa</span>
                            </div>
                          </div>

                          {/* Ruler 5: Falas por Assunto */}
                          <div className="space-y-1 pt-1 border-t border-gray-800/70">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-gray-200">Falas por Assunto (Notícia)</span>
                              <span className="font-bold text-emerald-300">
                                {turnsPerTopicVal} falas ({Math.floor(turnsPerTopicVal / 2)} de cada{turnsPerTopicVal % 2 === 1 ? '+' : ''})
                              </span>
                            </div>
                            <input
                              type="range"
                              min={2}
                              max={16}
                              step={1}
                              value={turnsPerTopicVal}
                              onChange={(e) => patchTalkShow({ turnsPerTopic: Number(e.target.value) })}
                              className="w-full accent-emerald-400 cursor-pointer"
                              aria-label="Quantidade de falas por assunto"
                            />
                            <div className="flex items-center justify-between text-[10px] text-gray-400">
                              <span>2 · Rápido</span>
                              <span>8 · 4 de cada (Padrão)</span>
                              <span>16 · Debate Longo</span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })()}

              {/* Broadcast Personas: Reporter Brasil, Reporter America (EUA) & Sports Commentator */}
              <div className="pt-2.5 border-t border-gray-800 space-y-2.5">
                <ControlLabel>Jornalismo (Brasil &amp; América) e Esportes</ControlLabel>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <OptionButton
                    onClick={() => {
                      setConfig((prev) => ({
                        ...prev,
                        modality:
                          prev.modality === 'reporter' ||
                          prev.modality === 'reporter-america' ||
                          prev.modality === 'sports-commentator'
                            ? 'general'
                            : prev.modality,
                      }));
                    }}
                    isActive={
                      config.modality !== 'reporter' &&
                      config.modality !== 'reporter-america' &&
                      config.modality !== 'sports-commentator'
                    }
                  >
                    Padrão
                  </OptionButton>
                  <OptionButton
                    onClick={() => {
                      setConfig((prev) => ({
                        ...prev,
                        modality: 'reporter',
                        businessName: 'Canal Brasil News',
                        newsCategory: prev.newsCategory ?? 'tecnologia',
                        regionId:
                          prev.regionId && prev.regionId.startsWith('us-')
                            ? 'sp-paulista'
                            : (prev.regionId ?? 'sp-paulista'),
                        sceneMode: prev.sceneMode === 'talk-show' ? 'seated-chair' : (prev.sceneMode ?? 'seated-chair'),
                        chairStyle: 'news-desk',
                        clothingStyle: prev.gender === 'male' ? 'suit-tie' : 'blazer',
                        shirtColor: '#1E3A5F',
                      }));
                      setPreviewFraming('full');
                    }}
                    isActive={config.modality === 'reporter'}
                  >
                    Repórter Brasil
                  </OptionButton>
                  <OptionButton
                    onClick={() => {
                      setConfig((prev) => ({
                        ...prev,
                        modality: 'reporter-america',
                        businessName: 'América News EUA',
                        newsCategory: prev.newsCategory ?? 'atualidades',
                        regionId:
                          prev.regionId && prev.regionId.startsWith('us-')
                            ? prev.regionId
                            : 'us-nyc',
                        sceneMode: prev.sceneMode === 'talk-show' ? 'seated-chair' : (prev.sceneMode ?? 'seated-chair'),
                        chairStyle: 'news-desk',
                        clothingStyle: prev.gender === 'male' ? 'suit-tie' : 'blazer',
                        shirtColor: '#172554',
                      }));
                      setPreviewFraming('full');
                    }}
                    isActive={config.modality === 'reporter-america'}
                  >
                    Repórter América (EUA)
                  </OptionButton>
                  <OptionButton
                    onClick={() => {
                      setConfig((prev) => ({
                        ...prev,
                        modality: 'sports-commentator',
                        businessName: 'Arena Esporte Total',
                        sceneMode: prev.sceneMode === 'talk-show' ? 'seated-chair' : (prev.sceneMode ?? 'seated-chair'),
                        chairStyle: 'news-desk',
                        clothingStyle: prev.gender === 'male' ? 'blazer' : 'jacket',
                        shirtColor: '#0F172A',
                      }));
                      setPreviewFraming('full');
                    }}
                    isActive={config.modality === 'sports-commentator'}
                  >
                    Comentarista Esportivo
                  </OptionButton>
                </div>

                {(config.modality === 'reporter' ||
                  config.modality === 'reporter-america' ||
                  config.modality === 'sports-commentator') && (
                  <div className="space-y-2 bg-gray-950/55 p-2 rounded-lg border border-gray-800">
                    <div className="grid grid-cols-2 gap-1.5">
                      <OptionButton
                        onClick={() => setConfig((prev) => ({ ...prev, newsImagesEnabled: true }))}
                        isActive={config.newsImagesEnabled !== false}
                      >
                        Imagens da Notícia: On
                      </OptionButton>
                      <OptionButton
                        onClick={() => setConfig((prev) => ({ ...prev, newsImagesEnabled: false }))}
                        isActive={config.newsImagesEnabled === false}
                      >
                        Imagens da Notícia: Off
                      </OptionButton>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-300 mb-1">
                        Região, Cidade &amp; Modo de Falar (Brasil / EUA)
                      </span>
                      <select
                        aria-label="Região e modo de falar do repórter"
                        value={config.regionId ?? 'sp-paulista'}
                        onChange={(e) =>
                          setConfig((prev) => ({ ...prev, regionId: e.target.value as BrazilRegionId }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-gray-900 border border-gray-700 text-white focus:outline-none focus:border-amber-400"
                      >
                        <optgroup label="Brasil">
                          {BRAZIL_ONLY_REGIONS.map((reg) => (
                            <option key={reg.id} value={reg.id}>
                              {reg.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Estados Unidos (América)">
                          {US_ONLY_REGIONS.map((reg) => (
                            <option key={reg.id} value={reg.id}>
                              {reg.label}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>
                  </div>
                )}

                {/* Daily News Beat Selector for Reporter & Reporter America */}
                {(config.modality === 'reporter' || config.modality === 'reporter-america') && (
                  <div className="space-y-2 bg-gray-950/55 p-2.5 rounded-lg border border-sky-500/30">
                    <span className="block text-[11px] font-semibold text-sky-300">
                      Assunto da Reportagem do Dia
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {NEWS_CATEGORY_OPTIONS.map((cat) => (
                        <OptionButton
                          key={cat.id}
                          onClick={() =>
                            setConfig((prev) => ({ ...prev, newsCategory: cat.id as NewsCategory }))
                          }
                          isActive={(config.newsCategory ?? 'tecnologia') === cat.id}
                        >
                          {cat.label}
                        </OptionButton>
                      ))}
                    </div>
                    <input
                      type="text"
                      maxLength={140}
                      value={config.newsCustomTopic ?? ''}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, newsCustomTopic: e.target.value }))
                      }
                      placeholder="Pauta específica opcional (ex.: IA, dólar, inflação, Copa...)"
                      className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}

                {/* Custom Match / Sports Focus for Sports Commentator */}
                {config.modality === 'sports-commentator' && (
                  <div className="space-y-1.5 bg-gray-950/55 p-2.5 rounded-lg border border-emerald-500/30">
                    <span className="block text-[11px] font-semibold text-emerald-300">
                      Tema / Jogo do Dia (opcional)
                    </span>
                    <input
                      type="text"
                      maxLength={140}
                      value={config.newsCustomTopic ?? ''}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, newsCustomTopic: e.target.value }))
                      }
                      placeholder="Ex.: Rodada do Brasileirão, Champions League, NBA, Fórmula 1..."
                      className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Body Type, Silhouette, Shoulders & Pose */}
            <div className="space-y-3.5 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700 pb-1.5">
                <h3 className="text-sm font-bold text-cyan-200">
                  {config.gender === 'male' ? 'Corpo Masculino, Ombros e Postura' : 'Corpo Feminino, Ombros e Postura'}
                </h3>
                <span className="text-[11px] text-pink-300/90 font-medium">
                  {activeBodyTypeOptions.find(o => o.value === effectiveBodyType)?.hint ?? activeBodyTypeOptions[0].hint}
                </span>
              </div>

              {/* Gender-specific Body Types */}
              <div>
                <ControlLabel>
                  {config.gender === 'male' ? 'Tipo de Corpo Masculino' : 'Tipo de Corpo Feminino'}
                </ControlLabel>
                <div className="grid grid-cols-3 gap-2">
                  {activeBodyTypeOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => {
                        setConfig(prev => ({ ...prev, bodyType: opt.value }));
                        setPreviewFraming('waist');
                      }}
                      isActive={effectiveBodyType === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
              </div>

              {/* Body Poses & Harmonic Rotation */}
              <div className="pt-2 border-t border-gray-700/60 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <ControlLabel>Posição do Corpo (Postura)</ControlLabel>
                  <span className="text-[10px] text-cyan-300/90 font-medium">
                    {bodyPoseOptions.find(o => o.value === effectiveBodyPose)?.hint}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {bodyPoseOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => {
                        setConfig(prev => ({ ...prev, bodyPose: opt.value }));
                        setPreviewBodyYaw(null);
                        setPreviewFraming('full');
                      }}
                      isActive={effectiveBodyPose === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>

                {/* Leg Poses with Grounded Feet */}
                <div className="pt-2 border-t border-gray-700/50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <ControlLabel>Pose das Pernas e Pés</ControlLabel>
                    <span className="text-[10px] text-cyan-300/90 font-medium">
                      {legPoseOptions.find(o => o.value === effectiveLegPose)?.hint}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {legPoseOptions.map(opt => (
                      <OptionButton
                        key={opt.value}
                        onClick={() => {
                          setConfig(prev => ({ ...prev, legPose: opt.value }));
                          setPreviewFraming('full');
                        }}
                        isActive={effectiveLegPose === opt.value}
                      >
                        {opt.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>

                {/* Base Torso & Shoulder Rotation */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="bodyRotationSlider" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                      Giro do Corpo / Ombros ({effectiveBodyRotation === 0 ? 'Natural 0°' : `${effectiveBodyRotation > 0 ? '+' : ''}${effectiveBodyRotation}°`})
                    </label>
                    {effectiveBodyRotation !== 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfig(prev => ({ ...prev, bodyRotation: 0 }));
                          setPreviewBodyYaw(null);
                          setPreviewFraming('waist');
                        }}
                        className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                      >
                        Centralizar
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    id="bodyRotationSlider"
                    min="-28"
                    max="28"
                    step="1"
                    value={effectiveBodyRotation}
                    onChange={e => {
                      setConfig(prev => ({ ...prev, bodyRotation: Number(e.target.value) }));
                      setPreviewBodyYaw(null);
                      setPreviewFraming('waist');
                    }}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400">
                    <span>Esquerda -28°</span>
                    <span>Frente 0°</span>
                    <span>Direita +28°</span>
                  </div>
                </div>

                {/* Independent Hip Yaw Rotation up to ±45° */}
                <div className="space-y-1 pt-2 border-t border-gray-700/50">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="hipRotationSlider" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                      Giro do Quadril ({effectiveHipRotation === 0 ? 'Natural 0°' : `${effectiveHipRotation > 0 ? '+' : ''}${effectiveHipRotation}°`})
                    </label>
                    <div className="flex items-center gap-1.5">
                      {[-45, 0, 45].map(deg => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() => {
                            setConfig(prev => ({ ...prev, hipRotation: deg }));
                            setPreviewFraming('full');
                          }}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                            effectiveHipRotation === deg
                              ? 'bg-cyan-600 text-white'
                              : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                          }`}
                        >
                          {deg === 0 ? '0°' : `${deg > 0 ? '+' : ''}${deg}°`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="range"
                    id="hipRotationSlider"
                    min="-45"
                    max="45"
                    step="1"
                    value={effectiveHipRotation}
                    onChange={e => {
                      setConfig(prev => ({ ...prev, hipRotation: Number(e.target.value) }));
                      setPreviewFraming('full');
                    }}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400">
                    <span>Esquerda -45°</span>
                    <span>Natural 0°</span>
                    <span>Direita +45°</span>
                  </div>
                </div>
              </div>

              {/* Physical Height + Bust / Chest Volume + Separation + Shoulder Width */}
              <div className="pt-2 border-t border-gray-700/60 space-y-3">
                {/* Altura / Estatura (Masculino e Feminino) */}
                <div className="space-y-1.5 pb-2 border-b border-gray-700/50">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="avatarHeightSlider" className="text-xs font-semibold uppercase tracking-wide text-cyan-200">
                      Altura / Estatura ({formatAvatarHeightMeters(effectiveAvatarHeight)})
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setConfig(prev => ({
                          ...prev,
                          avatarHeight: getDefaultAvatarHeight(prev.gender),
                        }));
                        setPreviewFraming('full');
                      }}
                      className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                    >
                      Padrão ({config.gender === 'male' ? '1,82 m' : '1,65 m'})
                    </button>
                  </div>
                  <input
                    type="range"
                    id="avatarHeightSlider"
                    min="0.86"
                    max="1.14"
                    step="0.01"
                    value={effectiveAvatarHeight}
                    onChange={e => {
                      setConfig(prev => ({ ...prev, avatarHeight: parseFloat(e.target.value) }));
                      setPreviewFraming('full');
                    }}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                  />
                  <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                    {[
                      { label: 'Baixo(a) · 1,55m', value: 0.89 },
                      { label: 'Fem. · 1,65m', value: 0.95 },
                      { label: 'Masc. · 1,82m', value: 1.05 },
                      { label: 'Alto(a) · 1,94m', value: 1.12 },
                    ].map(preset => (
                      <OptionButton
                        key={preset.label}
                        onClick={() => {
                          setConfig(prev => ({ ...prev, avatarHeight: preset.value }));
                          setPreviewFraming('full');
                        }}
                        isActive={Math.abs(effectiveAvatarHeight - preset.value) < 0.02}
                      >
                        {preset.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>

                {/* Volume do Busto / Peitoral */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="bustSizeSlider" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                      {config.gender === 'male' ? 'Volume do Peitoral' : 'Volume do Busto'} ({Math.round(((effectiveBustSize + 0.5) / 1.5) * 100)}%)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setConfig(prev => ({ ...prev, bustSize: prev.gender === 'male' ? 0.1 : 0.35 }));
                        setPreviewFraming('waist');
                      }}
                      className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                    >
                      Padrão
                    </button>
                  </div>
                  <input
                    type="range"
                    id="bustSizeSlider"
                    min="-0.5"
                    max="1"
                    step="0.05"
                    value={effectiveBustSize}
                    onChange={e => {
                      setConfig(prev => ({ ...prev, bustSize: parseFloat(e.target.value) }));
                      setPreviewFraming('waist');
                    }}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-pink-500"
                  />
                  <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                    {[
                      { label: 'Discreto', value: -0.35 },
                      { label: 'Natural', value: config.gender === 'male' ? 0.1 : 0.35 },
                      { label: 'Marcante', value: 0.85 },
                    ].map(preset => (
                      <OptionButton
                        key={preset.label}
                        onClick={() => {
                          setConfig(prev => ({ ...prev, bustSize: preset.value }));
                          setPreviewFraming('waist');
                        }}
                        isActive={Math.abs(effectiveBustSize - preset.value) < 0.12}
                      >
                        {preset.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>

                {/* Separação do Busto (Female) */}
                {config.gender === 'female' && (
                  <div className="space-y-1.5 pt-2 border-t border-gray-700/50">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="bustSeparationSlider" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                        Separação do Busto ({effectiveBustSeparation < 0.05 ? 'Juntos' : effectiveBustSeparation < 0.45 ? 'Natural' : 'Separados'})
                      </label>
                      {Math.abs(effectiveBustSeparation - 0.25) > 0.04 && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfig(prev => ({ ...prev, bustSeparation: 0.25 }));
                            setPreviewFraming('waist');
                          }}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                        >
                          Padrão
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="bustSeparationSlider"
                      min="-0.3"
                      max="1"
                      step="0.05"
                      value={effectiveBustSeparation}
                      onChange={e => {
                        setConfig(prev => ({ ...prev, bustSeparation: parseFloat(e.target.value) }));
                        setPreviewFraming('waist');
                      }}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-pink-400"
                    />
                    <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                      {[
                        { label: 'Mais Juntos', value: -0.2 },
                        { label: 'Natural', value: 0.25 },
                        { label: 'Separados', value: 0.8 },
                      ].map(preset => (
                        <OptionButton
                          key={preset.label}
                          onClick={() => {
                            setConfig(prev => ({ ...prev, bustSeparation: preset.value }));
                            setPreviewFraming('waist');
                          }}
                          isActive={Math.abs(effectiveBustSeparation - preset.value) < 0.14}
                        >
                          {preset.label}
                        </OptionButton>
                      ))}
                    </div>
                  </div>
                )}

                {/* Largura dos Ombros */}
                <div className="space-y-1.5 pt-2 border-t border-gray-700/50">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="shoulderWidthSlider" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                      Largura dos Ombros ({formatMorphPercent(effectiveShoulderWidth)})
                    </label>
                    {Math.abs(effectiveShoulderWidth) > 0.03 && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfig(prev => ({ ...prev, shoulderWidth: 0 }));
                          setPreviewFraming('waist');
                        }}
                        className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                      >
                        Padrão
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    id="shoulderWidthSlider"
                    min="-0.4"
                    max="1"
                    step="0.05"
                    value={effectiveShoulderWidth}
                    onChange={e => {
                      setConfig(prev => ({ ...prev, shoulderWidth: parseFloat(e.target.value) }));
                      setPreviewFraming('waist');
                    }}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                  />
                  <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                    {[
                      { label: 'Estreitos', value: -0.3 },
                      { label: 'Padrão', value: 0 },
                      { label: 'Largos', value: 0.45 },
                      { label: 'Muito Largos', value: 0.85 },
                    ].map(preset => (
                      <OptionButton
                        key={preset.label}
                        onClick={() => {
                          setConfig(prev => ({ ...prev, shoulderWidth: preset.value }));
                          setPreviewFraming('waist');
                        }}
                        isActive={Math.abs(effectiveShoulderWidth - preset.value) < 0.12}
                      >
                        {preset.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>

                {/* Musculatura: Bíceps & Antebraço + Trapézio + Presets Rápidos */}
                <div className="space-y-3 pt-2.5 border-t border-gray-700/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <ControlLabel>Definição Muscular (Bíceps, Antebraço, Trapézio e Ombros)</ControlLabel>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {[
                      {
                        label: 'Natural',
                        apply: (g: 'male' | 'female') => ({
                          bodyType: (g === 'male' ? 'balanced' : 'sculptural') as BodyType,
                          shoulderWidth: 0,
                          armMuscularity: 0,
                          trapeziusSize: 0,
                          bustSize: g === 'male' ? 0.1 : 0.35,
                        }),
                        active: effectiveArmMuscularity < 0.15 && effectiveTrapeziusSize < 0.15 && effectiveShoulderWidth < 0.2,
                      },
                      {
                        label: 'Atlético',
                        apply: () => ({
                          bodyType: 'athletic' as BodyType,
                          shoulderWidth: 0.35,
                          armMuscularity: 0.45,
                          trapeziusSize: 0.35,
                          bustSize: 0.35,
                        }),
                        active: effectiveArmMuscularity >= 0.3 && effectiveArmMuscularity < 0.7 && effectiveTrapeziusSize >= 0.25 && effectiveTrapeziusSize < 0.65,
                      },
                      {
                        label: 'Musculoso',
                        apply: () => ({
                          bodyType: 'muscular' as BodyType,
                          shoulderWidth: 0.65,
                          armMuscularity: 0.9,
                          trapeziusSize: 0.75,
                          bustSize: 0.65,
                        }),
                        active: effectiveArmMuscularity >= 0.7 && effectiveArmMuscularity < 1.1 && effectiveBodyType === 'muscular',
                      },
                      {
                        label: 'Muito Musculoso',
                        apply: () => ({
                          bodyType: 'muscular' as BodyType,
                          shoulderWidth: 0.95,
                          armMuscularity: 1.3,
                          trapeziusSize: 1.2,
                          bustSize: 0.9,
                        }),
                        active: effectiveArmMuscularity >= 1.1 && effectiveTrapeziusSize >= 1.0,
                      },
                    ].map(preset => (
                      <OptionButton
                        key={preset.label}
                        onClick={() => {
                          setConfig(prev => ({
                            ...prev,
                            ...preset.apply(prev.gender),
                          }));
                          setPreviewFraming('waist');
                        }}
                        isActive={preset.active}
                      >
                        {preset.label}
                      </OptionButton>
                    ))}
                  </div>

                  {/* Bíceps e Antebraço */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="armMuscularitySlider" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                        Bíceps e Antebraço ({Math.round((effectiveArmMuscularity / 1.4) * 100)}%)
                      </label>
                      {effectiveArmMuscularity > 0.04 && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfig(prev => ({ ...prev, armMuscularity: 0 }));
                            setPreviewFraming('waist');
                          }}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                        >
                          Zerar
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="armMuscularitySlider"
                      min="0"
                      max="1.4"
                      step="0.05"
                      value={effectiveArmMuscularity}
                      onChange={e => {
                        setConfig(prev => ({ ...prev, armMuscularity: parseFloat(e.target.value) }));
                        setPreviewFraming('waist');
                      }}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-emerald-400"
                    />
                    <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                      {[
                        { label: 'Natural', value: 0 },
                        { label: 'Definido', value: 0.45 },
                        { label: 'Forte', value: 0.9 },
                        { label: 'Máximo', value: 1.35 },
                      ].map(preset => (
                        <OptionButton
                          key={preset.label}
                          onClick={() => {
                            setConfig(prev => ({ ...prev, armMuscularity: preset.value }));
                            setPreviewFraming('waist');
                          }}
                          isActive={Math.abs(effectiveArmMuscularity - preset.value) < 0.14}
                        >
                          {preset.label}
                        </OptionButton>
                      ))}
                    </div>
                  </div>

                  {/* Trapézio */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="trapeziusSizeSlider" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                        Volume do Trapézio ({Math.round((effectiveTrapeziusSize / 1.4) * 100)}%)
                      </label>
                      {effectiveTrapeziusSize > 0.04 && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfig(prev => ({ ...prev, trapeziusSize: 0 }));
                            setPreviewFraming('waist');
                          }}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                        >
                          Zerar
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="trapeziusSizeSlider"
                      min="0"
                      max="1.4"
                      step="0.05"
                      value={effectiveTrapeziusSize}
                      onChange={e => {
                        setConfig(prev => ({ ...prev, trapeziusSize: parseFloat(e.target.value) }));
                        setPreviewFraming('waist');
                      }}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-amber-400"
                    />
                    <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                      {[
                        { label: 'Natural', value: 0 },
                        { label: 'Marcado', value: 0.45 },
                        { label: 'Forte', value: 0.9 },
                        { label: 'Máximo', value: 1.35 },
                      ].map(preset => (
                        <OptionButton
                          key={preset.label}
                          onClick={() => {
                            setConfig(prev => ({ ...prev, trapeziusSize: preset.value }));
                            setPreviewFraming('waist');
                          }}
                          isActive={Math.abs(effectiveTrapeziusSize - preset.value) < 0.14}
                        >
                          {preset.label}
                        </OptionButton>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Hair Styles */}
            <div className="space-y-3 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <h3 className="text-sm font-bold text-cyan-200 border-b border-gray-700 pb-1.5">Cabelo e Penteados</h3>
              <div className="space-y-2.5">
                <div>
                  <ControlLabel>{config.gender === 'male' ? 'Cortes Masculinos' : 'Cortes Femininos / Longos'}</ControlLabel>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {hairStyleOptions
                      .filter(opt => (config.gender === 'male' ? opt.group === 'male' : opt.group === 'female'))
                      .map(opt => (
                        <OptionButton
                          key={opt.value}
                          onClick={() => setConfig(prev => ({ ...prev, hairStyle: opt.value }))}
                          isActive={config.hairStyle === opt.value}
                        >
                          {opt.label}
                        </OptionButton>
                      ))}
                  </div>
                </div>
                <div className="pt-2 border-t border-gray-700/50">
                  <ControlLabel>{config.gender === 'male' ? 'Outros Estilos (Unissex / Longos)' : 'Cortes Curtos / Masculinos'}</ControlLabel>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {hairStyleOptions
                      .filter(opt => (config.gender === 'male' ? opt.group !== 'male' : opt.group !== 'female'))
                      .map(opt => (
                        <OptionButton
                          key={opt.value}
                          onClick={() => setConfig(prev => ({ ...prev, hairStyle: opt.value }))}
                          isActive={config.hairStyle === opt.value}
                        >
                          {opt.label}
                        </OptionButton>
                      ))}
                  </div>
                </div>
              </div>
              <div>
                <ControlLabel>Cor do Cabelo</ControlLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    aria-label="Cor personalizada do cabelo"
                    value={config.hairColor}
                    onChange={e => setConfig(prev => ({ ...prev, hairColor: e.target.value }))}
                    className="w-8 h-8 p-0.5 bg-gray-700 border border-gray-600 rounded-lg cursor-pointer"
                  />
                  {hairColors.map(item => (
                    <button
                      type="button"
                      key={item.color}
                      onClick={() => setConfig(prev => ({ ...prev, hairColor: item.color }))}
                      className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer ${
                        config.hairColor.toLowerCase() === item.color.toLowerCase() ? 'border-cyan-400 scale-110' : 'border-gray-600'
                      }`}
                      style={{ backgroundColor: item.color }}
                      title={item.label}
                      aria-label={item.label}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Eyes, Iris Color, Eyelashes & Eyebrows */}
            <div className="space-y-3 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <h3 className="text-sm font-bold text-cyan-200 border-b border-gray-700 pb-1.5">Olhos, Cor, Cílios e Sobrancelhas</h3>
              <div>
                <ControlLabel>Formato dos Olhos</ControlLabel>
                <div className="grid grid-cols-3 gap-2">
                  {eyeShapeOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => setConfig(prev => ({ ...prev, eyeShape: opt.value }))}
                      isActive={config.eyeShape === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
              </div>

              <div>
                <ControlLabel>Cor dos Olhos</ControlLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    aria-label="Cor personalizada dos olhos"
                    value={config.irisColor}
                    onChange={e => setConfig(prev => ({ ...prev, irisColor: e.target.value }))}
                    className="w-8 h-8 p-0.5 bg-gray-700 border border-gray-600 rounded-lg cursor-pointer"
                  />
                  {eyeColors.map(item => (
                    <button
                      type="button"
                      key={item.color}
                      onClick={() => setConfig(prev => ({ ...prev, irisColor: item.color }))}
                      className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer ${
                        config.irisColor.toLowerCase() === item.color.toLowerCase() ? 'border-cyan-400 scale-110' : 'border-gray-600'
                      }`}
                      style={{ backgroundColor: item.color }}
                      title={item.label}
                      aria-label={item.label}
                    />
                  ))}
                </div>
              </div>

              <div>
                <ControlLabel>Cílios</ControlLabel>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {eyelashOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => handleLashChange(opt.value)}
                      isActive={effectiveLashStyle === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
              </div>

              <div>
                <ControlLabel>Sobrancelhas</ControlLabel>
                <div className="grid grid-cols-3 gap-2">
                  {eyebrowOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => setConfig(prev => ({ ...prev, eyebrowShape: opt.value }))}
                      isActive={config.eyebrowShape === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
              </div>

              {/* Eye Spacing & Contoured Eyes (Bolsas, Olheiras, Olhos Fundos) */}
              <div className="pt-3 border-t border-gray-700/60 space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="eyeSpacing" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                      Separação dos Olhos ({formatMorphPercent(effectiveEyeSpacing)})
                    </label>
                    {effectiveEyeSpacing !== 0 && (
                      <button
                        type="button"
                        onClick={() => setConfig(prev => ({ ...prev, eyeSpacing: 0 }))}
                        className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                      >
                        Zerar
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    id="eyeSpacing"
                    min="-1"
                    max="1"
                    step="0.05"
                    value={effectiveEyeSpacing}
                    onChange={e => setConfig(prev => ({ ...prev, eyeSpacing: parseFloat(e.target.value) }))}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                    <span>Mais Próximos</span>
                    <span>Padrão</span>
                    <span>Mais Separados</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="eyeBagsIntensity" className="text-[11px] font-semibold uppercase tracking-wide text-gray-300">
                        Bolsas ({Math.round(effectiveEyeBags * 100)}%)
                      </label>
                      {effectiveEyeBags > 0 && (
                        <button
                          type="button"
                          onClick={() => setConfig(prev => ({ ...prev, eyeBagsIntensity: 0 }))}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
                        >
                          0%
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="eyeBagsIntensity"
                      min="0"
                      max="1"
                      step="0.05"
                      value={effectiveEyeBags}
                      onChange={e => setConfig(prev => ({ ...prev, eyeBagsIntensity: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="darkCirclesIntensity" className="text-[11px] font-semibold uppercase tracking-wide text-gray-300">
                        Olheiras ({Math.round(effectiveDarkCircles * 100)}%)
                      </label>
                      {effectiveDarkCircles > 0 && (
                        <button
                          type="button"
                          onClick={() => setConfig(prev => ({ ...prev, darkCirclesIntensity: 0 }))}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
                        >
                          0%
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="darkCirclesIntensity"
                      min="0"
                      max="1"
                      step="0.05"
                      value={effectiveDarkCircles}
                      onChange={e => setConfig(prev => ({ ...prev, darkCirclesIntensity: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="deepSetEyesIntensity" className="text-[11px] font-semibold uppercase tracking-wide text-gray-300">
                        Olhos Fundos ({Math.round(effectiveDeepSetEyes * 100)}%)
                      </label>
                      {effectiveDeepSetEyes > 0 && (
                        <button
                          type="button"
                          onClick={() => setConfig(prev => ({ ...prev, deepSetEyesIntensity: 0 }))}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
                        >
                          0%
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="deepSetEyesIntensity"
                      min="0"
                      max="1"
                      step="0.05"
                      value={effectiveDeepSetEyes}
                      onChange={e => setConfig(prev => ({ ...prev, deepSetEyesIntensity: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Face Shape, Golden Ratio, Nose & Mouth */}
            <div className="space-y-3 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700 pb-2">
                <h3 className="text-sm font-bold text-cyan-200">Rosto, Nariz e Boca</h3>
                <button
                  type="button"
                  onClick={handleApplyGoldenRatio}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-200 text-[11px] font-bold tracking-wide transition-colors cursor-pointer whitespace-nowrap"
                  title="Harmoniza olhos, nariz, maçãs, maxilar e boca seguindo a proporção áurea facial (φ = 1,618)"
                >
                  φ Proporção Áurea do Rosto
                </button>
              </div>
              <div>
                <ControlLabel>Formato do Rosto</ControlLabel>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {faceShapeOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => setConfig(prev => ({ ...prev, faceShape: opt.value }))}
                      isActive={config.faceShape === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3 pt-3 border-t border-gray-700/60">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="cheekboneFullness" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                        Maçãs / Bochechas ({formatMorphPercent(effectiveCheekboneFullness)})
                      </label>
                      {effectiveCheekboneFullness !== 0 && (
                        <button
                          type="button"
                          onClick={() => setConfig(prev => ({ ...prev, cheekboneFullness: 0 }))}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                        >
                          Zerar
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="cheekboneFullness"
                      min="-1"
                      max="1"
                      step="0.05"
                      value={effectiveCheekboneFullness}
                      onChange={e => setConfig(prev => ({ ...prev, cheekboneFullness: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                      <span>Finas</span>
                      <span>Natural</span>
                      <span>Cheias</span>
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="chinSize" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                        Tamanho do Queixo ({formatMorphPercent(effectiveChinSize)})
                      </label>
                      {effectiveChinSize !== 0 && (
                        <button
                          type="button"
                          onClick={() => setConfig(prev => ({ ...prev, chinSize: 0 }))}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                        >
                          Zerar
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="chinSize"
                      min="-1"
                      max="1"
                      step="0.05"
                      value={effectiveChinSize}
                      onChange={e => setConfig(prev => ({ ...prev, chinSize: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                      <span>Menor</span>
                      <span>Natural</span>
                      <span>Maior</span>
                    </div>
                  </div>
                </div>

                {/* Jawline Definition Slider (especially sculpted for male faces up to 1.4) */}
                <div className="mt-3 pt-3 border-t border-gray-700/60">
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="jawDefinition" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                      Definição do Maxilar ({Math.round(effectiveJawDefinition * 100)}%)
                    </label>
                    <button
                      type="button"
                      onClick={() => setConfig(prev => ({ ...prev, jawDefinition: prev.gender === 'male' ? 0.72 : 0.22 }))}
                      className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                    >
                      Padrão
                    </button>
                  </div>
                  <input
                    type="range"
                    id="jawDefinition"
                    min="0"
                    max={config.gender === 'male' ? '1.4' : '1'}
                    step="0.05"
                    value={Math.min(config.gender === 'male' ? 1.4 : 1, effectiveJawDefinition)}
                    onChange={e => setConfig(prev => ({ ...prev, jawDefinition: parseFloat(e.target.value) }))}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                    <span>Suave</span>
                    <span>Natural</span>
                    <span>Marcado</span>
                    <span>{config.gender === 'male' ? 'Ultra Marcado' : 'Esculpido'}</span>
                  </div>
                  <div className={`grid ${config.gender === 'male' ? 'grid-cols-5' : 'grid-cols-4'} gap-1.5 mt-2`}>
                    {(config.gender === 'male'
                      ? [
                          { label: 'Suave', value: 0.1 },
                          { label: 'Natural', value: 0.45 },
                          { label: 'Marcado', value: 0.8 },
                          { label: 'Forte', value: 1.1 },
                          { label: 'Ultra', value: 1.4 },
                        ]
                      : [
                          { label: 'Suave', value: 0.1 },
                          { label: 'Natural', value: 0.4 },
                          { label: 'Marcado', value: 0.75 },
                          { label: 'Esculpido', value: 1.0 },
                        ]
                    ).map(preset => (
                      <OptionButton
                        key={preset.label}
                        onClick={() => setConfig(prev => ({ ...prev, jawDefinition: preset.value }))}
                        isActive={Math.abs(effectiveJawDefinition - preset.value) < 0.12}
                      >
                        {preset.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <ControlLabel>Formato do Nariz</ControlLabel>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {noseOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => setConfig(prev => ({ ...prev, noseShape: opt.value }))}
                      isActive={effectiveNoseShape === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
                <div className="mt-3 pt-3 border-t border-gray-700/60">
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="nostrilWidth" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                      Largura da Asa do Nariz / Narinas ({formatMorphPercent(effectiveNostrilWidth)})
                    </label>
                    {effectiveNostrilWidth !== 0 && (
                      <button
                        type="button"
                        onClick={() => setConfig(prev => ({ ...prev, nostrilWidth: 0 }))}
                        className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                      >
                        Zerar
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    id="nostrilWidth"
                    min="-0.8"
                    max="1.3"
                    step="0.05"
                    value={effectiveNostrilWidth}
                    onChange={e => setConfig(prev => ({ ...prev, nostrilWidth: parseFloat(e.target.value) }))}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                    <span>Estreita</span>
                    <span>Natural</span>
                    <span>Asa Larga</span>
                    <span>Bem Aberta</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 mt-2">
                    {[
                      { label: 'Estreita', value: -0.55 },
                      { label: 'Natural', value: 0 },
                      { label: 'Asa Larga', value: 0.65 },
                      { label: 'Bem Aberta', value: 1.25 },
                    ].map(preset => (
                      <OptionButton
                        key={preset.label}
                        onClick={() => setConfig(prev => ({ ...prev, nostrilWidth: preset.value }))}
                        isActive={Math.abs(effectiveNostrilWidth - preset.value) < 0.09}
                      >
                        {preset.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-gray-700/60">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <ControlLabel>Formato das Orelhas (com Hélice)</ControlLabel>
                    <div className="grid grid-cols-2 gap-2">
                      {earShapeOptions.map(opt => (
                        <OptionButton
                          key={opt.value}
                          onClick={() => setConfig(prev => ({ ...prev, earShape: opt.value }))}
                          isActive={effectiveEarShape === opt.value}
                        >
                          {opt.label}
                        </OptionButton>
                      ))}
                    </div>
                  </div>
                  <div>
                    <ControlLabel>Tamanho das Orelhas</ControlLabel>
                    <div className="grid grid-cols-3 gap-2">
                      {earSizeOptions.map(opt => (
                        <OptionButton
                          key={opt.value}
                          onClick={() => setConfig(prev => ({ ...prev, earSize: opt.value }))}
                          isActive={effectiveEarSize === opt.value}
                        >
                          {opt.label}
                        </OptionButton>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Ear Angle Slider */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="earAngle" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                      Ângulo das Orelhas ({formatMorphPercent(effectiveEarAngle)})
                    </label>
                    {effectiveEarAngle !== 0 && (
                      <button
                        type="button"
                        onClick={() => setConfig(prev => ({ ...prev, earAngle: 0 }))}
                        className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                      >
                        Zerar
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    id="earAngle"
                    min="-1"
                    max="1"
                    step="0.05"
                    value={effectiveEarAngle}
                    onChange={e => setConfig(prev => ({ ...prev, earAngle: parseFloat(e.target.value) }))}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                    <span>Coladas</span>
                    <span>Natural</span>
                    <span>Abertas</span>
                  </div>
                </div>

                {/* Earrings Selector */}
                <div>
                  <ControlLabel>Brincos e Acessórios de Orelha</ControlLabel>
                  <div className="grid grid-cols-3 gap-2">
                    {earringStyleOptions.map(opt => (
                      <OptionButton
                        key={opt.value}
                        onClick={() => setConfig(prev => ({ ...prev, earringStyle: opt.value }))}
                        isActive={effectiveEarringStyle === opt.value}
                      >
                        {opt.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <ControlLabel>Formato da Boca</ControlLabel>
                <div className="grid grid-cols-3 gap-2">
                  {mouthOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => setConfig(prev => ({ ...prev, mouthShape: opt.value }))}
                      isActive={config.mouthShape === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3 pt-3 border-t border-gray-700/60">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="mouthSize" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                        Tamanho da Boca ({formatMorphPercent(effectiveMouthSize)})
                      </label>
                      {effectiveMouthSize !== 0 && (
                        <button
                          type="button"
                          onClick={() => setConfig(prev => ({ ...prev, mouthSize: 0 }))}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                        >
                          Zerar
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="mouthSize"
                      min="-1"
                      max="1"
                      step="0.05"
                      value={effectiveMouthSize}
                      onChange={e => setConfig(prev => ({ ...prev, mouthSize: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                      <span>Menor</span>
                      <span>Natural</span>
                      <span>Maior</span>
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="lipFullness" className="text-xs font-semibold uppercase tracking-wide text-gray-300">
                        Volume dos Lábios ({formatMorphPercent(effectiveLipFullness)})
                      </label>
                      {effectiveLipFullness !== 0 && (
                        <button
                          type="button"
                          onClick={() => setConfig(prev => ({ ...prev, lipFullness: 0 }))}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                        >
                          Zerar
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      id="lipFullness"
                      min="-1"
                      max="1"
                      step="0.05"
                      value={effectiveLipFullness}
                      onChange={e => setConfig(prev => ({ ...prev, lipFullness: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                      <span>Finos</span>
                      <span>Natural</span>
                      <span>Carnudos</span>
                    </div>
                  </div>
                </div>

                {/* Sculpted Teeth & Central Diastema Gap Bar */}
                <div className="mt-3 pt-3 border-t border-gray-700/60 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="toothGap" className="text-xs font-semibold uppercase tracking-wide text-cyan-200">
                      Dentes — Espaço no Meio / Diastema ({effectiveToothGap <= 0.02 ? 'Juntos' : `${Math.round(effectiveToothGap * 100)}%`})
                    </label>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (isPreviewingTeeth) {
                            setIsPreviewingTeeth(false);
                            if (teethPreviewTimerRef.current !== null) {
                              window.clearTimeout(teethPreviewTimerRef.current);
                              teethPreviewTimerRef.current = null;
                            }
                          } else {
                            pulseTeethPreview(5500);
                          }
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                          isPreviewingTeeth
                            ? 'bg-cyan-500 text-gray-950'
                            : 'bg-gray-700 hover:bg-gray-600 text-cyan-200'
                        }`}
                        title="Abrir sorriso na prévia para visualizar os dentes"
                      >
                        {isPreviewingTeeth ? 'Mostrando Dentes' : 'Ver Dentes'}
                      </button>
                      {effectiveToothGap > 0.02 && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfig(prev => ({ ...prev, toothGap: 0 }));
                            pulseTeethPreview();
                          }}
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                        >
                          Zerar
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    id="toothGap"
                    min="0"
                    max="1"
                    step="0.05"
                    value={effectiveToothGap}
                    onChange={e => {
                      setConfig(prev => ({ ...prev, toothGap: parseFloat(e.target.value) }));
                      pulseTeethPreview();
                    }}
                    className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400">
                    <span>Juntos</span>
                    <span>Leve</span>
                    <span>Marcante</span>
                    <span>Bem Aberto</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { label: 'Juntos', value: 0 },
                      { label: 'Leve', value: 0.35 },
                      { label: 'Marcante', value: 0.7 },
                      { label: 'Bem Aberto', value: 1.0 },
                    ].map(preset => (
                      <OptionButton
                        key={preset.label}
                        onClick={() => {
                          setConfig(prev => ({ ...prev, toothGap: preset.value }));
                          pulseTeethPreview();
                        }}
                        isActive={Math.abs(effectiveToothGap - preset.value) < 0.08}
                      >
                        {preset.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <ControlLabel htmlFor="lipColor">Cor dos Lábios</ControlLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    id="lipColor"
                    aria-label="Cor personalizada dos lábios"
                    value={config.lipColor}
                    onChange={e => setConfig(prev => ({ ...prev, lipColor: e.target.value }))}
                    className="w-8 h-8 p-0.5 bg-gray-700 border border-gray-600 rounded-lg cursor-pointer"
                  />
                  {lipColors.map(item => (
                    <button
                      type="button"
                      key={item.color}
                      onClick={() => setConfig(prev => ({ ...prev, lipColor: item.color }))}
                      className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer ${
                        config.lipColor.toLowerCase() === item.color.toLowerCase() ? 'border-cyan-400 scale-110' : 'border-gray-600'
                      }`}
                      style={{ backgroundColor: item.color }}
                      title={item.label}
                      aria-label={item.label}
                    />
                  ))}
                </div>
              </div>

              {config.gender === 'male' && (
                <div>
                  <ControlLabel>Barba (Cortes & Texturas)</ControlLabel>
                  <div className="grid grid-cols-3 gap-1.5">
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'none' }))} isActive={config.facialHairStyle === 'none'}>Nenhuma</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'light-stubble' }))} isActive={config.facialHairStyle === 'light-stubble'}>Barba Rala</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'unshaven' }))} isActive={config.facialHairStyle === 'unshaven'}>Por Fazer</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'stubble' }))} isActive={config.facialHairStyle === 'stubble'}>Curta</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'short-boxed' }))} isActive={config.facialHairStyle === 'short-boxed'}>Degradê Curta</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'boxed-beard' }))} isActive={config.facialHairStyle === 'boxed-beard'}>Desenhada</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'goatee' }))} isActive={config.facialHairStyle === 'goatee'}>Cavanhaque</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'van-dyke' }))} isActive={config.facialHairStyle === 'van-dyke'}>Van Dyke</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'anchor' }))} isActive={config.facialHairStyle === 'anchor'}>Âncora</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'mustache' }))} isActive={config.facialHairStyle === 'mustache'}>Bigode</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'chin-strap' }))} isActive={config.facialHairStyle === 'chin-strap'}>Contorno</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'beard' }))} isActive={config.facialHairStyle === 'beard'}>Cheia</OptionButton>
                    <OptionButton onClick={() => setConfig(prev => ({ ...prev, facialHairStyle: 'lumberjack' }))} isActive={config.facialHairStyle === 'lumberjack'}>Lenhador</OptionButton>
                  </div>
                </div>
              )}
            </div>

            {/* Predominant Emotional State (Serious <-> Playful) & Exaggerated Expressions */}
            <div className="space-y-3 bg-gray-900/40 p-3.5 rounded-xl border border-amber-500/30">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700 pb-2">
                <div>
                  <h3 className="text-sm font-bold text-amber-300">
                    Estado Emocional Predominante (Sério ↔ Brincalhão)
                  </h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Define o humor base do avatar, o tom da conversa e a variedade de expressões brincalhonas conforme a intensidade (morder o lábio, piscadinha sapeca, bochechas infladas, risada com dentes e língua, bico e caretas).
                  </p>
                  {activeExaggeratedPreviewLabel && (
                    <p className="text-[11px] text-amber-300 font-medium mt-1">
                      Expressão atual ({((exaggeratedTestTrigger - 1) % EXAGGERATED_EXPR_SHOWCASE_ORDER.length) + 1}/{EXAGGERATED_EXPR_SHOWCASE_ORDER.length}): {activeExaggeratedPreviewLabel}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setExaggeratedTestTrigger(t => t + 1)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white transition-colors cursor-pointer shrink-0"
                >
                  Ver Expressão Exagerada
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="emotionalToneSlider" className="font-semibold uppercase tracking-wide text-gray-300">
                    Personalidade corporal & gesticulação: {getEmotionalToneLabel(effectiveEmotionalTone)} ({Math.round(effectiveEmotionalTone * 100)}%)
                  </label>
                </div>
                <p className="text-[11px] text-gray-400">
                  Define trejeitos de corpo, articulação de joelhos e pés, giros de quadril e frequência de gesticulação.
                </p>
                <div className="flex items-center gap-2.5">
                  <span className="text-[11px] font-semibold text-gray-400 shrink-0">Sério</span>
                  <input
                    type="range"
                    id="emotionalToneSlider"
                    min="0"
                    max="1"
                    step="0.05"
                    value={effectiveEmotionalTone}
                    onChange={e => {
                      const val = parseFloat(e.target.value);
                      const nextMode: PersonalityMode = val >= 0.72 ? 'playful' : val <= 0.32 ? 'serious' : 'balanced';
                      setConfig(prev => ({ ...prev, emotionalTone: val, personalityMode: nextMode }));
                    }}
                    className="flex-1 h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-amber-400"
                  />
                  <span className="text-[11px] font-semibold text-amber-300 shrink-0">Brincalhão</span>
                </div>
                <div className="flex justify-between text-[10px] text-gray-400 px-9 -mt-1">
                  <span>Sério</span>
                  <span>Equilibrado</span>
                  <span>Brincalhão</span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {[
                    { mode: 'serious' as PersonalityMode, label: 'Sério', value: 0.14 },
                    { mode: 'balanced' as PersonalityMode, label: 'Equilibrado', value: 0.55 },
                    { mode: 'playful' as PersonalityMode, label: 'Brincalhão', value: 0.94 },
                  ].map(preset => (
                    <OptionButton
                      key={preset.label}
                      onClick={() => {
                        setConfig(prev => ({
                          ...prev,
                          personalityMode: preset.mode,
                          emotionalTone: preset.value,
                        }));
                        setPreviewFraming('full');
                        if (preset.value >= 0.75) {
                          setExaggeratedTestTrigger(t => t + 1);
                        }
                      }}
                      isActive={effectivePersonalityMode === preset.mode}
                    >
                      {preset.label}
                    </OptionButton>
                  ))}
                </div>

                {/* Dance Intensity Ruler ("Régua na Engrenagem") */}
                <div className="pt-3 mt-2 border-t border-gray-700/70 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <ControlLabel htmlFor="danceIntensitySlider">
                      Dancinhas por Contexto ({effectiveDanceIntensity <= 0.02 ? 'Desligado' : `${Math.round(effectiveDanceIntensity * 100)}%`})
                    </ControlLabel>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewFraming('full');
                        if (effectiveDanceIntensity <= 0.05) {
                          setConfig(prev => ({ ...prev, danceIntensity: 0.65 }));
                        }
                        setDanceTestTrigger(t => t + 1);
                      }}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-fuchsia-600 hover:bg-fuchsia-500 text-white transition-colors cursor-pointer shrink-0"
                    >
                      Testar Dancinha
                    </button>
                  </div>
                  <p className="text-[11px] text-gray-400">
                    Regula a frequência e a energia das pequenas dancinhas disparadas em reações alegres, música, elogios e risadas — adaptadas ao gênero ({config.gender === 'male' ? 'Masculino' : 'Feminino'}) e à personalidade ({effectivePersonalityMode === 'playful' ? 'Brincalhão' : effectivePersonalityMode === 'serious' ? 'Sério' : 'Equilibrado'}).
                  </p>
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-semibold text-gray-400 shrink-0">Off</span>
                    <input
                      type="range"
                      id="danceIntensitySlider"
                      min="0"
                      max="1"
                      step="0.05"
                      value={effectiveDanceIntensity}
                      onChange={e =>
                        setConfig(prev => ({ ...prev, danceIntensity: parseFloat(e.target.value) }))
                      }
                      className="flex-1 h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-fuchsia-400"
                    />
                    <span className="text-[11px] font-semibold text-fuchsia-300 shrink-0">Máx</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Natural Micro-Expressions & Personality Mannerisms */}
            <div className="space-y-3 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700 pb-2">
                <div>
                  <h3 className="text-sm font-bold text-emerald-300">
                    Trejeitos e Microexpressões (Personalidade)
                  </h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Movimentos naturais com boca, nariz, olhos e sobrancelhas que deixam o avatar mais vivo e expressivo.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleMicroExpressions}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      effectiveMicroEnabled
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow'
                        : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                    }`}
                  >
                    {effectiveMicroEnabled ? 'Ativado' : 'Ativar Trejeitos'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!effectiveMicroEnabled) {
                        handleSetMicroIntensity(0.65, true);
                      } else {
                        setMicroTestTrigger(t => t + 1);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors cursor-pointer"
                  >
                    Ver Trejeito
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerDirectMannerism('lip_bite')}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer"
                    title="Disparar o trejeito mordendo o lábio agora na prévia"
                  >
                    Morder Lábio
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="microExpressionsIntensity" className="font-semibold uppercase tracking-wide text-gray-300">
                    Intensidade dos Trejeitos: {effectiveMicroEnabled ? `${Math.round(effectiveMicroIntensity * 100)}%` : '0%'} ({getMicroLevelLabel(effectiveMicroIntensity, effectiveMicroEnabled)})
                  </label>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleAdjustMicroIntensity(-0.15)}
                    disabled={!effectiveMicroEnabled || effectiveMicroIntensity <= 0.01}
                    className="px-2.5 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-white transition-colors shrink-0 cursor-pointer"
                  >
                    − Diminuir
                  </button>
                  <input
                    type="range"
                    id="microExpressionsIntensity"
                    min="0"
                    max="1"
                    step="0.05"
                    value={effectiveMicroEnabled ? effectiveMicroIntensity : 0}
                    onChange={e => handleSetMicroIntensity(parseFloat(e.target.value))}
                    className="flex-1 h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleAdjustMicroIntensity(0.15)}
                    disabled={effectiveMicroEnabled && effectiveMicroIntensity >= 0.99}
                    className="px-2.5 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-white transition-colors shrink-0 cursor-pointer"
                  >
                    + Aumentar
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {[
                    { label: 'Discreto', value: 0.3 },
                    { label: 'Natural', value: 0.65 },
                    { label: 'Expressivo', value: 0.85 },
                    { label: 'Marcante', value: 1.0 },
                  ].map(preset => (
                    <OptionButton
                      key={preset.label}
                      onClick={() => handleSetMicroIntensity(preset.value, true)}
                      isActive={effectiveMicroEnabled && Math.abs(effectiveMicroIntensity - preset.value) < 0.06}
                    >
                      {preset.label}
                    </OptionButton>
                  ))}
                </div>
              </div>
            </div>

            {/* Expressive Hand Gestures */}
            <div className="space-y-3 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700 pb-2">
                <div>
                  <h3 className="text-sm font-bold text-sky-300">
                    Gesticulação com as Mãos (Comunicação)
                  </h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    20 gestos com dedos articulados — incluindo jogando os cabelos, coçando os cabelos, mão no queixo pensativa exagerada e gestos expressivos de fala.
                  </p>
                  {activeGesturePreviewLabel && effectiveHandsEnabled && (
                    <p className="text-[11px] text-sky-300 font-medium mt-1">
                      Gesto atual ({((handTestTrigger - 1) % GESTURE_SHOWCASE_ORDER.length) + 1}/{GESTURE_SHOWCASE_ORDER.length}): {activeGesturePreviewLabel}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleHandGestures}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      effectiveHandsEnabled
                        ? 'bg-sky-600 hover:bg-sky-500 text-white shadow'
                        : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                    }`}
                  >
                    {effectiveHandsEnabled ? 'Ativado' : 'Ativar Mãos'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!effectiveHandsEnabled) {
                        handleSetHandIntensity(0.72, true);
                      } else {
                        setHandTestTrigger(t => t + 1);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors cursor-pointer"
                  >
                    Ver Gesto
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="handGesturesIntensity" className="font-semibold uppercase tracking-wide text-gray-300">
                    Intensidade dos Gestos: {effectiveHandsEnabled ? `${Math.round(effectiveHandsIntensity * 100)}%` : '0%'} ({getMicroLevelLabel(effectiveHandsIntensity, effectiveHandsEnabled)})
                  </label>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleAdjustHandIntensity(-0.15)}
                    disabled={!effectiveHandsEnabled || effectiveHandsIntensity <= 0.01}
                    className="px-2.5 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-white transition-colors shrink-0 cursor-pointer"
                  >
                    − Diminuir
                  </button>
                  <input
                    type="range"
                    id="handGesturesIntensity"
                    min="0"
                    max="1"
                    step="0.05"
                    value={effectiveHandsEnabled ? effectiveHandsIntensity : 0}
                    onChange={e => handleSetHandIntensity(parseFloat(e.target.value))}
                    className="flex-1 h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleAdjustHandIntensity(0.15)}
                    disabled={effectiveHandsEnabled && effectiveHandsIntensity >= 0.99}
                    className="px-2.5 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-white transition-colors shrink-0 cursor-pointer"
                  >
                    + Aumentar
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {[
                    { label: 'Discreto', value: 0.35 },
                    { label: 'Natural', value: 0.72 },
                    { label: 'Expressivo', value: 0.88 },
                    { label: 'Marcante', value: 1.0 },
                  ].map(preset => (
                    <OptionButton
                      key={preset.label}
                      onClick={() => handleSetHandIntensity(preset.value, true)}
                      isActive={effectiveHandsEnabled && Math.abs(effectiveHandsIntensity - preset.value) < 0.06}
                    >
                      {preset.label}
                    </OptionButton>
                  ))}
                </div>
              </div>
            </div>

            {/* Lighting, Penumbra & Dynamic Expression Lines */}
            <div className="space-y-3.5 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <h3 className="text-sm font-bold text-cyan-200 border-b border-gray-700 pb-1.5">
                Iluminação, Sombreamento e Linhas de Expressão
              </h3>

              {/* Light Focus / Penumbra Orientation */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <ControlLabel>Orientação da Luz e Penumbra</ControlLabel>
                  <span className="text-[10px] text-amber-300/90 font-medium">
                    {lightDirectionOptions.find(o => o.value === effectiveLightDirection)?.hint}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {lightDirectionOptions.map(opt => {
                    const isActive =
                      config.lightBulbX === undefined &&
                      config.lightBulbY === undefined &&
                      effectiveLightDirection === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setConfig(prev => ({
                            ...prev,
                            lightDirection: opt.value,
                            lightBulbX: undefined,
                            lightBulbY: undefined,
                          }))
                        }
                        className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-amber-500 text-gray-950 shadow'
                            : 'bg-gray-700 hover:bg-gray-600 text-gray-200'
                        }`}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="h-3.5 w-3.5 shrink-0"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2.2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          {opt.value === 'left' && <path d="M19 12H5m0 0l6-6m-6 6l6 6" />}
                          {opt.value === 'right' && <path d="M5 12h14m0 0l-6-6m6 6l-6 6" />}
                          {opt.value === 'top' && <path d="M12 19V5m0 0l-6 6m6-6l6 6" />}
                          {opt.value === 'bottom' && <path d="M12 5v14m0 0l-6-6m6 6l-6 6" />}
                        </svg>
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Interactive Studio Light Bulb Positioner + Brightness + Full-Body Shadow */}
                <div className="pt-2.5 border-t border-gray-700/60 grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-3 items-center">
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-300">
                      Bulbo de Luz (Arraste)
                    </span>
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="Posição do bulbo de luz"
                      aria-valuenow={Math.round(effectiveBulbX * 100)}
                      onPointerDown={e => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        const bx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
                        const by = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
                        setConfig(prev => ({ ...prev, lightBulbX: bx, lightBulbY: by }));
                      }}
                      onPointerMove={e => {
                        if (!(e.buttons & 1)) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const bx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
                        const by = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
                        setConfig(prev => ({ ...prev, lightBulbX: bx, lightBulbY: by }));
                      }}
                      className="relative w-32 h-24 rounded-xl bg-gray-950/90 border border-amber-500/35 overflow-hidden cursor-crosshair touch-none select-none"
                    >
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          background: `radial-gradient(circle at ${((effectiveBulbX + 1) * 50).toFixed(1)}% ${((effectiveBulbY + 1) * 50).toFixed(1)}%, rgba(251, 191, 36, ${(0.28 * effectiveLightIntensity).toFixed(2)}), transparent 65%)`,
                        }}
                      />
                      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-9 rounded-full border border-gray-600/70 bg-gray-800/70 pointer-events-none" />
                      <div
                        className="absolute w-5 h-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-300 border-2 border-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.9)] pointer-events-none flex items-center justify-center"
                        style={{
                          left: `${((effectiveBulbX + 1) * 50).toFixed(1)}%`,
                          top: `${((effectiveBulbY + 1) * 50).toFixed(1)}%`,
                        }}
                      >
                        <div className="w-1.5 h-1.5 rounded-full bg-white" />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <ControlLabel htmlFor="lightIntensitySlider">
                        Potência do Bulbo de Luz ({Math.round(effectiveLightIntensity * 100)}%)
                      </ControlLabel>
                      <input
                        type="range"
                        id="lightIntensitySlider"
                        min="0.2"
                        max="1.2"
                        step="0.02"
                        value={effectiveLightIntensity}
                        onChange={e =>
                          setConfig(prev => ({ ...prev, lightIntensity: parseFloat(e.target.value) }))
                        }
                        className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-amber-400"
                      />
                    </div>
                    <div>
                      <ControlLabel htmlFor="bodyShadowIntensitySlider">
                        Sombra no Corpo Inteiro e Chão ({Math.round(effectiveBodyShadow * 100)}%)
                      </ControlLabel>
                      <input
                        type="range"
                        id="bodyShadowIntensitySlider"
                        min="0"
                        max="1"
                        step="0.02"
                        value={effectiveBodyShadow}
                        onChange={e =>
                          setConfig(prev => ({
                            ...prev,
                            bodyShadowIntensity: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Dramatic Shading Depth */}
              <div className="pt-2 border-t border-gray-700/60">
                <ControlLabel htmlFor="faceShadingIntensity">
                  Sombreamento e Realce da Face ({Math.round(effectiveFaceShading * 100)}%)
                </ControlLabel>
                <input
                  type="range"
                  id="faceShadingIntensity"
                  min="0"
                  max="1"
                  step="0.02"
                  value={effectiveFaceShading}
                  onChange={e => setConfig(prev => ({ ...prev, faceShadingIntensity: parseFloat(e.target.value) }))}
                  className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                />
                <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                  <span>Suave</span>
                  <span>Dramático</span>
                  <span>Intenso</span>
                </div>
              </div>

              {/* Independent Dynamic Expression Lines (Eyes, Forehead, Mouth) */}
              <div className="pt-2 border-t border-gray-700/60 space-y-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-cyan-300">
                    Linhas de Expressão (Dinâmicas na Fala e Emoções)
                  </div>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Movem-se naturalmente seguindo a entonação da voz e as emoções em cada área do rosto.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <ControlLabel htmlFor="eyeLinesIntensity">
                      Ao redor dos Olhos ({Math.round(effectiveEyeLines * 100)}%)
                    </ControlLabel>
                    <input
                      type="range"
                      id="eyeLinesIntensity"
                      min="0"
                      max="1"
                      step="0.05"
                      value={effectiveEyeLines}
                      onChange={e => {
                        const val = parseFloat(e.target.value);
                        setConfig(prev => ({
                          ...prev,
                          eyeLinesIntensity: val,
                          expressionLinesIntensity: Number(((val + (prev.mouthLinesIntensity ?? effectiveMouthLines)) / 2).toFixed(2)),
                        }));
                      }}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                      <span>Menos</span>
                      <span>Natural</span>
                      <span>Mais</span>
                    </div>
                  </div>

                  <div>
                    <ControlLabel htmlFor="foreheadLinesIntensity">
                      Testa e Vinco ({Math.round(effectiveForeheadLines * 100)}%)
                    </ControlLabel>
                    <input
                      type="range"
                      id="foreheadLinesIntensity"
                      min="0"
                      max="1"
                      step="0.05"
                      value={effectiveForeheadLines}
                      onChange={e => setConfig(prev => ({ ...prev, foreheadLinesIntensity: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                      <span>Menos</span>
                      <span>Natural</span>
                      <span>Mais</span>
                    </div>
                  </div>

                  <div>
                    <ControlLabel htmlFor="mouthLinesIntensity">
                      Ao redor da Boca ({Math.round(effectiveMouthLines * 100)}%)
                    </ControlLabel>
                    <input
                      type="range"
                      id="mouthLinesIntensity"
                      min="0"
                      max="1"
                      step="0.05"
                      value={effectiveMouthLines}
                      onChange={e => {
                        const val = parseFloat(e.target.value);
                        setConfig(prev => ({
                          ...prev,
                          mouthLinesIntensity: val,
                          expressionLinesIntensity: Number((((prev.eyeLinesIntensity ?? effectiveEyeLines) + val) / 2).toFixed(2)),
                        }));
                      }}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                      <span>Menos</span>
                      <span>Natural</span>
                      <span>Mais</span>
                    </div>
                  </div>
                </div>

                <div>
                  <ControlLabel>Estilo do Vinco entre os Olhos</ControlLabel>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {glabellaCreaseOptions.map(opt => (
                      <OptionButton
                        key={opt.value}
                        onClick={() => setConfig(prev => ({ ...prev, glabellaCreaseStyle: opt.value }))}
                        isActive={effectiveGlabellaStyle === opt.value}
                      >
                        {opt.label}
                      </OptionButton>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Skin & Neck Shadow */}
            <div className="space-y-3 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <h3 className="text-sm font-bold text-cyan-200 border-b border-gray-700 pb-1.5">Pele e Contorno</h3>
              <div>
                <ControlLabel>Tom de Pele</ControlLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    aria-label="Cor personalizada da pele"
                    value={config.skinColor}
                    onChange={e => setConfig(prev => ({ ...prev, skinColor: e.target.value }))}
                    className="w-8 h-8 p-0.5 bg-gray-700 border border-gray-600 rounded-lg cursor-pointer"
                  />
                  {skinTones.map(tone => (
                    <button
                      type="button"
                      key={tone}
                      onClick={() => setConfig(prev => ({ ...prev, skinColor: tone }))}
                      className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer ${
                        config.skinColor.toLowerCase() === tone.toLowerCase() ? 'border-cyan-400 scale-110' : 'border-gray-600'
                      }`}
                      style={{ backgroundColor: tone }}
                      aria-label={`Selecionar tom de pele ${tone}`}
                    />
                  ))}
                </div>
              </div>

              <div className="pt-2.5 border-t border-gray-700/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <ControlLabel>Textura de Pele</ControlLabel>
                  <span className="text-[11px] text-rose-300/90 font-medium">
                    {skinTextureOptions.find(o => o.value === effectiveSkinTexture)?.hint}
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {skinTextureOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => setConfig(prev => ({
                        ...prev,
                        skinTexture: opt.value,
                        skinTextureIntensity: opt.value !== 'smooth' && (prev.skinTextureIntensity ?? 0) < 0.15 ? 0.6 : (prev.skinTextureIntensity ?? 0.6),
                      }))}
                      isActive={effectiveSkinTexture === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
                {effectiveSkinTexture !== 'smooth' && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="skinTextureIntensity" className="font-semibold uppercase tracking-wide text-gray-300">
                        Intensidade da Textura ({Math.round(effectiveSkinTextureIntensity * 100)}%)
                      </label>
                      <button
                        type="button"
                        onClick={() => setConfig(prev => ({ ...prev, skinTextureIntensity: 0.6 }))}
                        className="text-[10px] text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                      >
                        Padrão
                      </button>
                    </div>
                    <input
                      type="range"
                      id="skinTextureIntensity"
                      min="0.1"
                      max="1"
                      step="0.05"
                      value={effectiveSkinTextureIntensity}
                      onChange={e => setConfig(prev => ({ ...prev, skinTextureIntensity: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-rose-400"
                    />
                    <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                      {[
                        { label: 'Suave', value: 0.3 },
                        { label: 'Natural', value: 0.6 },
                        { label: 'Marcante', value: 0.95 },
                      ].map(preset => (
                        <OptionButton
                          key={preset.label}
                          onClick={() => setConfig(prev => ({ ...prev, skinTextureIntensity: preset.value }))}
                          isActive={Math.abs(effectiveSkinTextureIntensity - preset.value) < 0.08}
                        >
                          {preset.label}
                        </OptionButton>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Skin beauty marks, dimples & character marks */}
              <div className="pt-2.5 border-t border-gray-700/60 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ControlLabel>Marcas e Pintas na Pele</ControlLabel>
                  <span className="text-[11px] text-rose-300/90 font-medium">
                    {beautyMarkOptions.find(o => o.value === effectiveBeautyMarks)?.hint}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {beautyMarkOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => setConfig(prev => ({ ...prev, beautyMarks: opt.value }))}
                      isActive={effectiveBeautyMarks === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
              </div>

              <div className="pt-2.5 border-t border-gray-700/60">
                <ControlLabel htmlFor="neckShadowOpacity">Sombra Pescoço / Contorno Queixo ({Math.round(config.neckShadowOpacity * 100)}%)</ControlLabel>
                <input
                  type="range"
                  id="neckShadowOpacity"
                  min="0"
                  max="1"
                  step="0.05"
                  value={config.neckShadowOpacity}
                  onChange={e => setConfig(prev => ({ ...prev, neckShadowOpacity: parseFloat(e.target.value) }))}
                  className="w-full h-2 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                />
              </div>
            </div>

            {/* Commercial Modality & Company Logo on Clothing */}
            <div className="space-y-3.5 bg-gradient-to-br from-cyan-950/35 to-gray-900/60 p-3.5 rounded-xl border border-cyan-500/35">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/20 pb-1.5">
                <h3 className="text-sm font-bold text-cyan-200">Modalidade Comercial, Elementos & Logo na Roupa</h3>
                <span className="text-[11px] text-cyan-300/90 font-medium">
                  Personalize para vendas, cardápio ou treinamento
                </span>
              </div>

              <div>
                <ControlLabel>Modalidade & Elemento Interativo do Avatar</ControlLabel>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {AVATAR_MODALITY_LIST.map((mod) => {
                    const active = (config.modality ?? 'general') === mod.id;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => {
                          setConfig((prev) => ({
                            ...prev,
                            modality: mod.id as AvatarModality,
                            businessName: prev.businessName || mod.defaultBusinessName,
                          }));
                          setPreviewFraming('waist');
                        }}
                        className={`text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'bg-cyan-500/25 border-cyan-400 text-white'
                            : 'bg-gray-800/80 border-gray-700 text-gray-300 hover:border-cyan-500/50'
                        }`}
                      >
                        <div className="text-xs font-bold truncate">{mod.shortLabel}</div>
                        <div className="text-[10px] text-gray-400 truncate mt-0.5">{mod.propLabel}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-700/60">
                <div>
                  <ControlLabel>Logo Bordado na Roupa (Recorte Automático)</ControlLabel>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 text-center bg-gray-800 hover:bg-gray-700 border border-gray-600 text-cyan-200 text-xs font-semibold py-2 px-3 rounded-lg cursor-pointer transition-colors">
                      {config.companyLogoDataUrl ? 'Trocar Logo Bordado' : 'Enviar Logo da Empresa'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return;
                          try {
                            const dataUrl = await processCompanyLogoFile(file);
                            if (dataUrl && dataUrl.length <= 72000) {
                              setConfig((prev) => ({ ...prev, companyLogoDataUrl: dataUrl }));
                              setPreviewFraming('waist');
                            }
                          } catch {
                            // Ignore malformed image uploads
                          }
                        }}
                      />
                    </label>
                    {config.companyLogoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setConfig((prev) => ({ ...prev, companyLogoDataUrl: '' }))}
                        className="px-2.5 py-2 rounded-lg text-xs bg-red-950/70 hover:bg-red-900 text-red-200 border border-red-800/70 cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-gray-400 mt-1">
                    Remove o fundo sólido automaticamente e borda o emblema direto no tecido, sem contorno externo.
                  </p>
                </div>

                <div>
                  <ControlLabel>Ou Crachá / Sigla na Roupa (Texto)</ControlLabel>
                  <input
                    type="text"
                    maxLength={14}
                    value={config.companyLogoText ?? ''}
                    onChange={(e) => {
                      setConfig((prev) => ({ ...prev, companyLogoText: e.target.value }));
                      setPreviewFraming('waist');
                    }}
                    placeholder="Ex.: PERSANO, FORNERIA..."
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              {(config.companyLogoDataUrl || config.companyLogoText) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <ControlLabel>Posição do Logo na Roupa</ControlLabel>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'left-chest', label: 'Peito Esq.' },
                          { id: 'center-chest', label: 'Centro' },
                          { id: 'right-chest', label: 'Peito Dir.' },
                        ] as { id: CompanyLogoPlacement; label: string }[]
                      ).map((pos) => (
                        <OptionButton
                          key={pos.id}
                          onClick={() => setConfig((prev) => ({ ...prev, companyLogoPlacement: pos.id }))}
                          isActive={(config.companyLogoPlacement ?? 'left-chest') === pos.id}
                        >
                          {pos.label}
                        </OptionButton>
                      ))}
                    </div>
                  </div>
                  <div>
                    <ControlLabel>
                      Tamanho do Logo ({Math.round((config.companyLogoSize ?? 1) * 100)}%)
                    </ControlLabel>
                    <input
                      type="range"
                      min={0.65}
                      max={1.45}
                      step={0.05}
                      value={config.companyLogoSize ?? 1}
                      onChange={(e) => setConfig((prev) => ({ ...prev, companyLogoSize: Number(e.target.value) }))}
                      className="w-full accent-cyan-500 cursor-pointer mt-1.5"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Dedicated Clothing, Patterns & Accessories Wardrobe Section */}
            <div className="space-y-3.5 bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-700 pb-2">
                <h3 className="text-sm font-bold text-cyan-200">Roupas Masculinas, Femininas & Calça Jeans</h3>
                <div className="flex items-center gap-1 bg-gray-800/90 border border-gray-700 rounded-lg p-0.5 text-[11px]">
                  {(
                    [
                      { id: 'male', label: 'Masculinas' },
                      { id: 'female', label: 'Femininas' },
                      { id: 'all', label: 'Todas' },
                    ] as const
                  ).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setWardrobeFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                        wardrobeFilter === tab.id
                          ? 'bg-cyan-500 text-gray-950'
                          : 'text-gray-300 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="text-[11px] text-cyan-300/90 font-medium -mt-1">
                {clothingStyleOptions.find(o => o.value === effectiveClothingStyle)?.hint}
              </div>

              {/* Quick Curated Looks (Filtered by Male / Female / All) */}
              <div>
                <ControlLabel>
                  {wardrobeFilter === 'male'
                    ? 'Looks Masculinos Prontos'
                    : wardrobeFilter === 'female'
                      ? 'Looks Femininos & Boutique'
                      : 'Looks Prontos (Masculinos e Femininos)'}
                </ControlLabel>
                <div className="flex flex-wrap gap-1.5">
                  {boutiqueLookPresets
                    .filter(p => wardrobeFilter === 'all' || p.genderGroup === wardrobeFilter || p.genderGroup === 'unisex')
                    .map(preset => {
                      const isMatch =
                        effectiveClothingStyle === preset.clothingStyle &&
                        effectiveClothingPattern === preset.clothingPattern &&
                        config.shirtColor.toLowerCase() === preset.shirtColor.toLowerCase();
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setConfig(prev => ({
                              ...prev,
                              clothingStyle: preset.clothingStyle,
                              bottomStyle: preset.bottomStyle ?? prev.bottomStyle,
                              footwearStyle: preset.footwearStyle ?? prev.footwearStyle,
                              pantsColor: preset.pantsColor ?? prev.pantsColor,
                              shirtColor: preset.shirtColor,
                              shirtSecondaryColor: preset.shirtSecondaryColor,
                              clothingPattern: preset.clothingPattern,
                              clothingAccessory: preset.clothingAccessory,
                            }));
                            setPreviewFraming(preset.framing);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            isMatch
                              ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                              : 'bg-gray-800/80 border-gray-700 text-gray-200 hover:border-cyan-500/60 hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Clothing & Dress Styles (Filtered by Male / Female / All) */}
              <div className="pt-2 border-t border-gray-700/60">
                <ControlLabel>
                  {wardrobeFilter === 'male'
                    ? 'Peças Masculinas & Unissex'
                    : wardrobeFilter === 'female'
                      ? 'Peças Femininas, Vestidos & Unissex'
                      : 'Todos os Modelos de Roupa'}
                </ControlLabel>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {clothingStyleOptions
                    .filter(opt => wardrobeFilter === 'all' || opt.genderGroup === wardrobeFilter || opt.genderGroup === 'unisex')
                    .map(opt => (
                      <OptionButton
                        key={opt.value}
                        onClick={() => {
                          setConfig(prev => ({ ...prev, clothingStyle: opt.value }));
                          setPreviewFraming('full');
                        }}
                        isActive={effectiveClothingStyle === opt.value}
                      >
                        {opt.label}
                      </OptionButton>
                    ))}
                </div>
              </div>

              {/* Bottom Style (Calça Jeans, Calça Social, Legging, Shorts) */}
              <div className="pt-2 border-t border-gray-700/60 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <ControlLabel>Parte de Baixo (Calça Jeans / Social / Legging)</ControlLabel>
                  <span className="text-[10px] text-cyan-300/90 font-medium">
                    {bottomStyleOptions.find(o => o.value === effectiveBottomStyle)?.hint}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {bottomStyleOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => {
                        setConfig(prev => ({
                          ...prev,
                          bottomStyle: opt.value,
                          pantsColor:
                            opt.value === 'jeans' && !prev.pantsColor
                              ? '#3B5F8A'
                              : prev.pantsColor,
                        }));
                        setPreviewFraming('full');
                      }}
                      isActive={effectiveBottomStyle === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>

                {/* Quick Denim Wash Presets for Calça Jeans */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 mr-1">
                    Lavagem Jeans:
                  </span>
                  {denimWashPresets.map(wash => {
                    const isActiveWash =
                      effectiveBottomStyle === 'jeans' &&
                      effectivePantsColor.toLowerCase() === wash.color.toLowerCase();
                    return (
                      <button
                        key={wash.label}
                        type="button"
                        onClick={() => {
                          setConfig(prev => ({
                            ...prev,
                            bottomStyle: 'jeans',
                            pantsColor: wash.color,
                          }));
                          setPreviewFraming('full');
                        }}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                          isActiveWash
                            ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                            : 'bg-gray-800/80 border-gray-700 text-gray-300 hover:border-gray-500 hover:text-white'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-white/30 shrink-0"
                          style={{ backgroundColor: wash.color }}
                        />
                        <span>{wash.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bottom / Jeans / Legging Color */}
              <div className="pt-2 border-t border-gray-700/60">
                <ControlLabel htmlFor="pantsColor">Cor da Calça / Jeans / Legging</ControlLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    id="pantsColor"
                    aria-label="Cor da calça ou legging"
                    value={effectivePantsColor}
                    onChange={e => {
                      setConfig(prev => ({ ...prev, pantsColor: e.target.value }));
                      setPreviewFraming('full');
                    }}
                    className="w-8 h-8 p-0.5 bg-gray-700 border border-gray-600 rounded-lg cursor-pointer"
                  />
                  {pantsColors.map(item => (
                    <button
                      type="button"
                      key={item.color}
                      title={item.label}
                      onClick={() => {
                        setConfig(prev => ({ ...prev, pantsColor: item.color }));
                        setPreviewFraming('full');
                      }}
                      className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer ${
                        effectivePantsColor.toLowerCase() === item.color.toLowerCase()
                          ? 'border-cyan-400 scale-110'
                          : 'border-gray-600'
                      }`}
                      style={{ backgroundColor: item.color }}
                      aria-label={`Selecionar cor ${item.label}`}
                    />
                  ))}
                </div>
              </div>

              {/* Footwear Style */}
              <div className="pt-2 border-t border-gray-700/60 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <ControlLabel>Calçado / Pés</ControlLabel>
                  <span className="text-[10px] text-cyan-300/90 font-medium">
                    {footwearStyleOptions.find(o => o.value === effectiveFootwearStyle)?.hint}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {footwearStyleOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => {
                        setConfig(prev => ({ ...prev, footwearStyle: opt.value }));
                        setPreviewFraming('full');
                      }}
                      isActive={effectiveFootwearStyle === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
              </div>

              {/* Primary Clothing Color */}
              <div className="pt-2 border-t border-gray-700/60">
                <ControlLabel htmlFor="shirtColor">Cor Principal da Roupa</ControlLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    id="shirtColor"
                    aria-label="Cor principal da roupa"
                    value={config.shirtColor}
                    onChange={e => setConfig(prev => ({ ...prev, shirtColor: e.target.value }))}
                    className="w-8 h-8 p-0.5 bg-gray-700 border border-gray-600 rounded-lg cursor-pointer"
                  />
                  {shirtColors.map(item => (
                    <button
                      type="button"
                      key={item.color}
                      title={item.label}
                      onClick={() => setConfig(prev => ({ ...prev, shirtColor: item.color }))}
                      className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer ${
                        config.shirtColor.toLowerCase() === item.color.toLowerCase()
                          ? 'border-cyan-400 scale-110'
                          : 'border-gray-600'
                      }`}
                      style={{ backgroundColor: item.color }}
                      aria-label={`Selecionar cor ${item.label}`}
                    />
                  ))}
                </div>
              </div>

              {/* Secondary / Inner Shirt / Tie / Detail Color */}
              <div className="pt-2 border-t border-gray-700/60">
                <ControlLabel htmlFor="shirtSecondaryColor">{secondaryColorLabel}</ControlLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    id="shirtSecondaryColor"
                    aria-label={secondaryColorLabel}
                    value={effectiveShirtSecondaryColor}
                    onChange={e => setConfig(prev => ({ ...prev, shirtSecondaryColor: e.target.value }))}
                    className="w-8 h-8 p-0.5 bg-gray-700 border border-gray-600 rounded-lg cursor-pointer"
                  />
                  {shirtSecondaryColors.map(item => (
                    <button
                      type="button"
                      key={item.color}
                      title={item.label}
                      onClick={() => setConfig(prev => ({ ...prev, shirtSecondaryColor: item.color }))}
                      className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer ${
                        effectiveShirtSecondaryColor.toLowerCase() === item.color.toLowerCase()
                          ? 'border-cyan-400 scale-110'
                          : 'border-gray-600'
                      }`}
                      style={{ backgroundColor: item.color }}
                      aria-label={`Selecionar cor secundária ${item.label}`}
                    />
                  ))}
                </div>
              </div>

              {/* Fabric Pattern / Texture */}
              <div className="pt-2 border-t border-gray-700/60">
                <ControlLabel>Estampa / Tecido</ControlLabel>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {clothingPatternOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => {
                        const isDress =
                          effectiveClothingStyle === 'floral-dress' ||
                          effectiveClothingStyle === 'dark-goth-dress' ||
                          effectiveClothingStyle === 'punk-newwave-dress';
                        setConfig(prev => ({ ...prev, clothingPattern: opt.value }));
                        setPreviewFraming(isDress ? 'thighs' : 'waist');
                      }}
                      isActive={effectiveClothingPattern === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
              </div>

              {/* Neck Accessories */}
              <div className="pt-2 border-t border-gray-700/60">
                <ControlLabel>Acessórios</ControlLabel>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {clothingAccessoryOptions.map(opt => (
                    <OptionButton
                      key={opt.value}
                      onClick={() => {
                        setConfig(prev => ({ ...prev, clothingAccessory: opt.value }));
                        setPreviewFraming('waist');
                      }}
                      isActive={effectiveClothingAccessory === opt.value}
                    >
                      {opt.label}
                    </OptionButton>
                  ))}
                </div>
              </div>
            </div>

            {/* Mobile Save Model section (visible on very narrow screens <640px) */}
            <div className="sm:hidden bg-gray-900/40 p-3.5 rounded-xl border border-gray-700/60 space-y-2.5">
              <h3 className="text-sm font-bold text-cyan-200 border-b border-gray-700 pb-1.5">
                Salvar &amp; Gerenciar Personagens (Av. {editingSeat === 'host' ? '1' : '2'})
              </h3>
              <form onSubmit={handleSaveNamedModel} className="flex gap-2">
                <input
                  type="text"
                  value={modelName}
                  onChange={e => setModelName(e.target.value)}
                  placeholder={`Nome (ex: ${activeSeatName})`}
                  maxLength={32}
                  className="flex-1 min-w-0 bg-gray-900 border border-gray-600 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="submit"
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-3 py-1.5 rounded-lg text-xs transition-colors shrink-0 cursor-pointer"
                >
                  Salvar
                </button>
              </form>
              {saveFeedback && <p className="text-xs text-emerald-400 font-medium">{saveFeedback}</p>}
              {savedModels.length > 0 && (
                <div className="space-y-1.5">
                  {savedModels.map(model => (
                    <div key={model.id} className="flex flex-col gap-1 bg-gray-900/80 border border-gray-700 rounded-lg px-2.5 py-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => applyCharacterPresetToSeat(model.config, model.name, editingSeat)}
                          className="text-xs font-semibold truncate text-left flex-1 hover:text-cyan-300"
                        >
                          {model.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteModel(model.id)}
                          className="p-0.5 text-gray-400 hover:text-red-400"
                          aria-label={`Excluir modelo ${model.name}`}
                        >
                          ×
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            switchEditingSeat('host');
                            applyCharacterPresetToSeat(model.config, model.name, 'host');
                          }}
                          className="flex-1 py-1 bg-cyan-700/80 hover:bg-cyan-600 text-white rounded text-[10px] font-semibold"
                        >
                          → Avatar 1
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            switchEditingSeat('guest', true);
                            applyCharacterPresetToSeat(model.config, model.name, 'guest');
                          }}
                          className="flex-1 py-1 bg-amber-600/85 hover:bg-amber-500 text-white rounded text-[10px] font-semibold"
                        >
                          → Avatar 2
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        </div>

        {/* Always-visible Sticky Footer Actions (pinned cleanly at bottom on both Mobile & Desktop) */}
        <div className="flex justify-end gap-2 sm:gap-3 px-3 sm:px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gray-900/95 border-t border-gray-700 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="font-orbitron font-bold text-xs py-2 px-3 sm:px-4 rounded-lg transition-colors bg-gray-700 hover:bg-gray-600 cursor-pointer"
          >
            Redefinir
          </button>
          <button
            type="button"
            onClick={onClose}
            className="font-orbitron font-bold text-xs py-2 px-3 sm:px-4 rounded-lg transition-colors bg-red-600 hover:bg-red-500 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onSave(buildFinalConfigToSave())}
            className="font-orbitron font-bold text-xs py-2 px-4 sm:px-5 rounded-lg transition-colors bg-green-600 hover:bg-green-500 cursor-pointer"
          >
            {hostDraft.sceneMode === 'talk-show' ? 'Aplicar 2 Avatares' : 'Aplicar Avatar'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AvatarCustomizer;
