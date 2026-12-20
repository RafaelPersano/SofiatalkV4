export const AgentStatus = {
  IDLE: 'IDLE',
  CONNECTING: 'CONNECTING',
  PREPARING: 'PREPARING',
  LISTENING: 'LISTENING',
  THINKING: 'THINKING',
  SPEAKING: 'SPEAKING',
  ERROR: 'ERROR',
} as const;
export type AgentStatus = (typeof AgentStatus)[keyof typeof AgentStatus];

export const Sentiment = {
  NEUTRAL: 'NEUTRAL',
  HAPPY: 'HAPPY',
  SURPRISED: 'SURPRISED',
  DOUBTFUL: 'DOUBTFUL',
  ANGRY: 'ANGRY',
  SAD: 'SAD',
  FEARFUL: 'FEARFUL',
} as const;
export type Sentiment = (typeof Sentiment)[keyof typeof Sentiment];

export interface TranscriptMessage {
  speaker: 'user' | 'model';
  text: string;
}

export type HairStyle =
  | 'default'
  | 'swept-back'
  | 'bob'
  | 'spiky'
  | 'ponytail'
  | 'bun'
  | 'loose'
  | 'bangs'
  | 'side-part'
  | 'wavy-loose'
  | 'wavy-full'
  | 'curly'
  | 'braids'
  | 'pixie'
  | 'long-straight'
  | 'half-up'
  | 'curtain-bangs'
  | 'side-swept'
  | 'layered-wisps'
  | 'fade-short'
  | 'undercut'
  | 'pompadour'
  | 'buzz-cut'
  | 'textured-crop'
  | 'slick-back-man'
  | 'curly-fade'
  | 'military-cut'
  | 'high-fade'
  | 'soft-mohawk'
  | 'wolf-cut'
  | 'gel-slick-back';

export type FaceShape =
  | 'delicate-oval'
  | 'soft-v'
  | 'pear'
  | 'oval'
  | 'heart'
  | 'round'
  | 'diamond'
  | 'square';

export type EyeShape = 'round' | 'almond' | 'narrow' | 'cat' | 'wide' | 'hooded';
export type EyebrowShape = 'arched' | 'straight' | 'rounded' | 'thick' | 'bold-male' | 'soft-angled' | 'thin';

export type NoseShape =
  | 'delicate'
  | 'button'
  | 'upturned'
  | 'straight'
  | 'greek'
  | 'italian'
  | 'german'
  | 'latin'
  | 'latin-american'
  | 'afro'
  | 'wide'
  | 'broad-flared'
  | 'nubian'
  | 'wide-flat'
  | 'aquiline'
  | 'defined';

export type EarShape = 'natural' | 'round' | 'slightly-pointed' | 'pointed';
export type EarSize = 'small' | 'medium' | 'large';
export type EarringStyle =
  | 'none'
  | 'stud-gold'
  | 'stud-silver'
  | 'pearl'
  | 'small-hoop'
  | 'large-hoop'
  | 'drop-crystal'
  | 'ear-cuff'
  | 'cross-stud';

export type MouthShape =
  | 'neutral'
  | 'smile'
  | 'wide-smile'
  | 'full'
  | 'cupid'
  | 'heart'
  | 'petite'
  | 'soft-pout'
  | 'thin';

export type EyelashStyle = 'none' | 'natural' | 'long' | 'voluminous';
export type FacialHairStyle =
  | 'none'
  | 'light-stubble'
  | 'unshaven'
  | 'stubble'
  | 'short-boxed'
  | 'boxed-beard'
  | 'goatee'
  | 'van-dyke'
  | 'anchor'
  | 'mustache'
  | 'chin-strap'
  | 'beard'
  | 'lumberjack';
export type GlabellaCreaseStyle = 'none' | 'single' | 'double' | 'deep';
export type LightDirection = 'left' | 'right' | 'top' | 'bottom';
export type SkinTexture = 'smooth' | 'natural' | 'freckles' | 'dewy' | 'matte' | 'textured';
export type BeautyMarkStyle =
  | 'none'
  | 'madonna-right'
  | 'madonna-left'
  | 'cindy-lip'
  | 'under-eye'
  | 'cheek-lip'
  | 'nose-bridge'
  | 'chin-cheek'
  | 'dimples'
  | 'scattered'
  | 'eyebrow-scar';
export type Voice = 'Zephyr' | 'Puck' | 'Charon' | 'Kore' | 'Fenrir';

export type ClothingStyle =
  | 'tshirt'
  | 'vneck'
  | 'plunge-blouse'
  | 'sweetheart-top'
  | 'tank-top'
  | 'off-shoulder'
  | 'sport-top'
  | 'sport-tee'
  | 'track-jacket'
  | 'floral-dress'
  | 'dark-goth-dress'
  | 'punk-newwave-dress'
  | 'polo'
  | 'dress-shirt'
  | 'blazer'
  | 'suit-tie'
  | 'hoodie'
  | 'turtleneck'
  | 'jacket'
  | 'cardigan';

export type BottomStyle =
  | 'auto'
  | 'legging'
  | 'sport-shorts'
  | 'jeans'
  | 'tailored';

export type FootwearStyle =
  | 'auto'
  | 'sneakers'
  | 'boots'
  | 'classic'
  | 'barefoot';

export type ClothingPattern =
  | 'solid'
  | 'stripes-h'
  | 'stripes-v'
  | 'plaid'
  | 'dots'
  | 'knit'
  | 'floral'
  | 'floral-dark'
  | 'lace-goth'
  | 'punk-tartan';

export type BodyType =
  | 'sculptural'
  | 'curvy'
  | 'slim'
  | 'athletic'
  | 'balanced'
  | 'muscular'
  | 'broad';

export type BodyPose =
  | 'relaxed'
  | 'three-quarter-left'
  | 'three-quarter-right'
  | 'contrapposto'
  | 'hand-on-hip'
  | 'hand-on-hip-left'
  | 'both-hands-hips'
  | 'hands-clasped'
  | 'crossed-arms'
  | 'hands-on-thighs'
  | 'hand-on-thigh-right'
  | 'hand-on-thigh-left'
  | 'hip-and-thigh'
  | 'hands-in-pockets'
  | 'hand-in-pocket-right'
  | 'hand-in-pocket-left';

export type LegPose =
  | 'natural'
  | 'relaxed-open'
  | 'contrapposto'
  | 'crossed-ankle'
  | 'wide-stance'
  | 'step-forward'
  | 'heel-pop'
  | 'weight-left'
  | 'weight-right'
  | 'weight-shift-auto';

export type PersonalityMode = 'playful' | 'balanced' | 'serious';

export type ClothingAccessory =
  | 'none'
  | 'necklace-gold'
  | 'necklace-silver'
  | 'necklace-pearl'
  | 'choker'
  | 'scarf';

export interface AvatarConfig {
  gender: 'male' | 'female';
  voice: Voice;
  skinColor: string;
  hairColor: string;
  irisColor: string;
  shirtColor: string;
  shirtSecondaryColor?: string;
  pantsColor?: string;
  bodyType?: BodyType;
  /** Bust fullness (female) or chest/pectoral fullness (male): -0.5 to 1 */
  bustSize?: number;
  /** Horizontal separation between breasts (female): -0.3 (closer) to 1.0 (separated) */
  bustSeparation?: number;
  /** Physical height scale factor: 0.84 (baixo) .. 1.15 (muito alto). Defaults: 1.05 male, 0.95 female */
  avatarHeight?: number;
  /** Shoulder width adjustment: -0.4 to 1.0 */
  shoulderWidth?: number;
  /** Biceps & forearm muscularity boost: 0 (natural) to 1.4 (muito musculoso) */
  armMuscularity?: number;
  /** Trapezius & upper-shoulder neck muscularity boost: 0 (natural) to 1.4 (muito musculoso) */
  trapeziusSize?: number;
  /** Body posture / stance */
  bodyPose?: BodyPose;
  /** Standing leg pose with feet grounded on floor */
  legPose?: LegPose;
  /** Base torso rotation angle in degrees (-28 to +28); 0 = neutral harmonic follow */
  bodyRotation?: number;
  /** Independent hip yaw rotation angle in degrees (-45 to +45); 0 = natural autonomous hip turns */
  hipRotation?: number;
  clothingStyle?: ClothingStyle;
  bottomStyle?: BottomStyle;
  footwearStyle?: FootwearStyle;
  clothingPattern?: ClothingPattern;
  clothingAccessory?: ClothingAccessory;
  lipColor: string;
  hairStyle: HairStyle;
  faceShape: FaceShape;
  eyeShape: EyeShape;
  eyebrowShape: EyebrowShape;
  noseShape?: NoseShape;
  earShape?: EarShape;
  earSize?: EarSize;
  /** Ear flare/protrusion angle: -1 (colada na cabeça) to 0 (natural) to +1 (aberta/saliente) */
  earAngle?: number;
  /** Earring / ear jewelry style */
  earringStyle?: EarringStyle;
  /** Sculpted jawline / gonial angle sharpness: 0 (suave) to 1.4 (maxilar ultra marcado masculino) */
  jawDefinition?: number;
  mouthShape: MouthShape;
  facialHairStyle: FacialHairStyle;
  hasEyelashes: boolean;
  eyelashStyle?: EyelashStyle;
  neckShadowOpacity: number;
  faceShadingIntensity?: number;
  /** Full-body directional shadow intensity (0..1) */
  bodyShadowIntensity?: number;
  /** Interactive light bulb horizontal position (-1 left .. +1 right) */
  lightBulbX?: number;
  /** Interactive light bulb vertical position (-1 top .. +1 bottom) */
  lightBulbY?: number;
  /** Light bulb brightness / power (0..1) */
  lightIntensity?: number;
  expressionLinesIntensity?: number;
  eyeLinesIntensity?: number;
  mouthLinesIntensity?: number;
  glabellaCreaseStyle?: GlabellaCreaseStyle;
  foreheadLinesIntensity?: number;
  lightDirection?: LightDirection;
  cheekboneFullness?: number;
  chinSize?: number;
  mouthSize?: number;
  lipFullness?: number;
  nostrilWidth?: number;
  /** Horizontal eye separation: -1 (olhos mais próximos) to 0 (padrão) to +1 (olhos mais afastados) */
  eyeSpacing?: number;
  /** Lower-eyelid eye bags / bolsas nos olhos: 0 (nenhuma) to 1 (marcadas) */
  eyeBagsIntensity?: number;
  /** Under-eye dark circles / olheiras: 0 (nenhuma) to 1 (marcadas) */
  darkCirclesIntensity?: number;
  /** Deep-set orbital socket hollow / olhos fundos: 0 (natural) to 1 (profundos) */
  deepSetEyesIntensity?: number;
  microExpressionsEnabled?: boolean;
  microExpressionsIntensity?: number;
  handGesturesEnabled?: boolean;
  handGesturesIntensity?: number;
  /** Predominant emotional state: 0 = Sério, 0.5 = Equilibrado, 1 = Muito Brincalhão */
  emotionalTone?: number;
  /** High-level personality trait shaping body mannerisms, knee/foot motion, hip turns & gesticulation */
  personalityMode?: PersonalityMode;
  /** Optional custom personality traits / debate bio (e.g. "Produtor cultural da Vila Buarque") */
  personalityNote?: string;
  /** Context-triggered personality mini-dance intensity & frequency (0 = off .. 1 = max) */
  danceIntensity?: number;
  skinTexture?: SkinTexture;
  skinTextureIntensity?: number;
  beautyMarks?: BeautyMarkStyle;
  /** Central upper-incisor gap (diastema): 0 = touching, 1 = wide charming gap */
  toothGap?: number;
  /** Commercial/training niche modality controlling interactive props and sales/training behavior */
  modality?: AvatarModality;
  /** Business or brand name represented by this avatar */
  businessName?: string;
  /** Compressed raster PNG/JPEG/WEBP company logo displayed on the avatar's clothing */
  companyLogoDataUrl?: string;
  /** Short fallback brand text / monogram displayed on the clothing if no image logo is uploaded */
  companyLogoText?: string;
  /** Placement of the company logo on the avatar's chest */
  companyLogoPlacement?: CompanyLogoPlacement;
  /** Scale multiplier for the clothing logo (0.6..1.5, default 1) */
  companyLogoSize?: number;
  /** Scene framing mode: standing full-body, seated in a studio chair, or two-avatar Talk Show */
  sceneMode?: AvatarSceneMode;
  /** Chair style when seated-chair or talk-show is active */
  chairStyle?: ChairStyle;
  /** Daily news beat when reporter modality is active */
  newsCategory?: NewsCategory;
  /** Optional custom headline/topic for reporter or sports-commentator broadcast */
  newsCustomTopic?: string;
  /** Dual-avatar face-to-face Talk Show configuration */
  talkShowConfig?: TalkShowConfig;
  /** Whether to dynamically pull and show real news images for the current broadcast/reporter topic */
  newsImagesEnabled?: boolean;
  /** Selected Brazilian region/neighborhood persona for regional slang, cadence, and local references */
  regionId?: BrazilRegionId;
  /** Broadcast / reporter spoken language: Portuguese (Brazil) or English (regional expressions) */
  speechLanguage?: BroadcastSpeechLanguage;
  /** Whether to weave current viral/trending Brazilian expressions into broadcasts & live speech */
  useTrendingExpressions?: boolean;
}

export type BroadcastSpeechLanguage = 'pt-BR' | 'en-US';

export type BrazilRegionId =
  | 'brasil-neutro'
  | 'sp-paulista'
  | 'sp-faria-lima'
  | 'sp-jardins'
  | 'sp-moema'
  | 'sp-vila-buarque'
  | 'rj-carioca'
  | 'rj-barra'
  | 'rj-leblon'
  | 'mg-bh'
  | 'ba-salvador'
  | 'pe-recife'
  | 'rs-poa'
  | 'pr-curitiba'
  | 'us-america'
  | 'us-miami'
  | 'us-nyc'
  | 'us-nj'
  | 'us-vegas'
  | 'us-texas'
  | 'us-california'
  | 'us-chicago'
  | 'us-orlando';

export interface RegionProfile {
  id: BrazilRegionId;
  country: 'BR' | 'US';
  label: string;
  shortLabel: string;
  cityState: string;
  expressions: string[];
  accentCue: string;
  englishExpressions?: string[];
  englishAccentCue?: string;
  corporateStyle?: boolean;
  localReferences: string;
}

export interface TrendingExpression {
  phrase: string;
  meaning: string;
  tag?: string;
}

export type AvatarSceneMode = 'standing' | 'seated-chair' | 'talk-show';

export type ChairStyle = 'studio' | 'executive' | 'news-desk';

export type NewsCategory = 'tecnologia' | 'economia' | 'atualidades' | 'esportes';

export type SocialTrendPlatform = 'all' | 'instagram' | 'x';

export interface TalkShowTopicPreset {
  label: string;
  category?: string;
  topic: string;
  hostTopic: string;
  guestTopic: string;
  isDaily?: boolean;
  platform?: 'instagram' | 'x' | 'both' | 'web';
  hashtag?: string;
  buzzNote?: string;
  sourceUrl?: string;
}

export interface TalkShowConfig {
  topic: string;
  hostName: string;
  hostTopic: string;
  guestName: string;
  guestTopic: string;
  guestGender: 'male' | 'female';
  guestVoice: Voice;
  guestSkinColor: string;
  guestHairColor: string;
  guestHairStyle: HairStyle;
  guestShirtColor: string;
  guestClothingStyle: ClothingStyle;
  /** Complete independent appearance + personality configuration for Avatar 2 (Direita / Convidado) */
  guestAvatarConfig?: AvatarConfig;
  /** Personality overrides synced for Talk Show AI dialogue generation */
  hostPersonality?: PersonalityMode;
  hostPersonalityNote?: string;
  guestPersonality?: PersonalityMode;
  guestPersonalityNote?: string;
  /** 0 (cordial/diplomático) to 100 (polêmica alta/deboche ácido) */
  polemicLevel?: number;
  /** 0 (previsível/linear) to 100 (imprevisível/brincadeiras/quebras de ritmo) */
  unpredictabilityLevel?: number;
  /** 0 (troca leve) to 100 (intensidade máxima de argumentos tentando convencer o outro) */
  persuasionLevel?: number;
  /** 0 (clássico/convencional) to 100 (originalidade máxima, fora do clichê e sem assuntos maçantes) */
  originalityLevel?: number;
  /** Total presenter speeches per news topic before auto-rotating (default 8 = 4 falas de cada) */
  turnsPerTopic?: number;
  /** Whether Talk Show avatars sit in studio chairs or debate standing up */
  posture?: 'seated' | 'standing';
  /** Enable automatic TV multi-camera cuts (wide, close-ups, reaction shots, detail punch-ins) */
  directorCamerasEnabled?: boolean;
  /** Automatically rotate to the next topic in the queue every few turns */
  autoRotateTopics?: boolean;
  /** Studio backdrop lighting mood */
  studioTheme?: 'late-night' | 'podcast-warm' | 'arena-blue';
  /** Dynamically pull and display real images matching the active Talk Show topic */
  newsImagesEnabled?: boolean;
  /** Regional Brazilian accent, neighborhood slang & local vibe for the Talk Show */
  regionId?: BrazilRegionId;
  /** Talk Show spoken language: Portuguese (Brazil) or English (regional expressions) */
  speechLanguage?: BroadcastSpeechLanguage;
  /** Actively weave current viral Brazilian trends & slang into the Talk Show banter */
  useTrendingExpressions?: boolean;
}

export interface NewsImageItem {
  url: string;
  displayUrl: string;
  title: string;
  source: string;
}

export interface TalkShowTurn {
  id: string;
  speaker: 'host' | 'guest' | 'user';
  speakerName: string;
  text: string;
  sentiment?: Sentiment;
  summaryPoint?: string;
  voiceStyle?: string;
  rhythmCue?: 'fast' | 'normal' | 'dramatic';
  reactionCue?: 'laugh' | 'shock' | 'skeptic' | 'nod';
  timestamp: number;
}

export interface BroadcastReport {
  headline: string;
  subheadline: string;
  category: string;
  script: string;
  sentiment: Sentiment;
  sources: StudySource[];
  generatedAt: number;
}

export type AvatarModality =
  | 'general'
  | 'reporter'
  | 'reporter-america'
  | 'sports-commentator'
  | 'tech-training'
  | 'property-maintenance'
  | 'food-pizza'
  | 'food-burger'
  | 'food-sweets';

export type CompanyLogoPlacement = 'left-chest' | 'center-chest' | 'right-chest';

export interface CatalogItem {
  id: string;
  name: string;
  priceBrl: number;
  description: string;
  category?: string;
  imageUrl?: string;
}

export interface SavedAvatarModel {
  id: string;
  name: string;
  config: AvatarConfig;
  createdAt: number;
}

export interface SharedAvatarRecord {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  name: string;
  businessName: string;
  modality: AvatarModality;
  whatsappNumber: string;
  welcomeMessage: string;
  catalogItems: CatalogItem[];
  avatarConfig: AvatarConfig;
  isPublic: boolean;
  shareViews: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClientLeadRecord {
  id: string;
  avatarId: string;
  avatarName: string;
  ownerId: string;
  modality: AvatarModality;
  clientName: string;
  clientContact: string;
  selectedItems: string[];
  summary: string;
  keyPoints: string[];
  clientIntent: string;
  estimatedTicket: string;
  transcriptPreview: string;
  status: 'new' | 'contacted' | 'closed';
  createdAt?: unknown;
}

export type AccountType = 'merchant' | 'customer';

export type OrderKanbanStatus =
  | 'new'
  | 'preparing'
  | 'ready'
  | 'delivering'
  | 'completed'
  | 'cancelled';

export type PaymentMethod =
  | 'pix'
  | 'credit_card'
  | 'debit_card'
  | 'cash'
  | 'transfer'
  | 'pending';

export interface OrderItem {
  name: string;
  quantity: number;
  unitPriceBrl: number;
  notes?: string;
  imageUrl?: string;
}

export interface OrderDraft {
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryDate?: string;
  deliveryWindow?: string;
  deliveryEstimate?: string;
  paymentMethod: PaymentMethod;
  paymentDetails?: string;
  items: OrderItem[];
  notes: string;
  totalBrl: number;
  updatedAtMs: number;
}

export interface OrderRecord {
  id: string;
  sequenceNumber: number;
  orderCode: string;
  merchantId: string;
  merchantName: string;
  avatarId: string;
  avatarName: string;
  businessName: string;
  modality: AvatarModality;
  customerId: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryDate?: string;
  deliveryWindow?: string;
  deliveryEstimate?: string;
  paymentMethod: PaymentMethod;
  paymentDetails: string;
  items: OrderItem[];
  totalBrl: number;
  notes: string;
  summary: string;
  kanbanStatus: OrderKanbanStatus;
  source: 'voice_live' | 'drawer_form';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudySource {
  title: string;
  url: string;
}

export type StudyMaterialType = 'topic' | 'link' | 'file';

export interface StudyMaterial {
  id: string;
  type: StudyMaterialType;
  title: string;
  queryOrOrigin: string;
  summary: string;
  keyPoints: string[];
  quizQuestions: string[];
  contentForTutor: string;
  sources: StudySource[];
  active: boolean;
  createdAt: number;
}

export interface ApiUsageMetadata {
  promptTokens: number;
  outputTokens: number;
  audioTokens?: number;
  hostingRequests: number;
}