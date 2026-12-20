export type ShowcaseImageCase = {
    id: string;
    title: string;
    category: string;
    date: string;
    likes: number;
    model: string;
    dimensions: string;
    aspectRatio: string;
    quality: string;
    imageUrl: string;
    refImageUrl: string;
    prompt: string;
};

export type ShowcaseVideoCase = {
    id: string;
    title: string;
    category: string;
    duration: string;
    date: string;
    likes: number;
    description: string;
    coverUrl: string;
    videoUrl: string;
};

export const SHOWCASE_IMAGE_CATEGORIES = ["全部", "电商主图", "美妆奢品", "食品饮品", "服饰穿搭", "产品营销", "海报创意"] as const;

export const SHOWCASE_VIDEO_CATEGORIES = ["全部", "短剧带货", "痛点解决", "口播测评", "场景种草", "品牌大片"] as const;

export const SHOWCASE_IMAGE_CASES: ShowcaseImageCase[] = [
    {
        "id": "headphones-poster",
        "title": "旗舰降噪耳机商业海报",
        "category": "电商主图",
        "date": "2026-10-18",
        "likes": 842,
        "model": "GPT-Image-2",
        "dimensions": "1024x1280",
        "aspectRatio": "4:5",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/headphones-poster.webp",
        "refImageUrl": "/shop-showcase/refs/headphones-poster.webp",
        "prompt": "输出一个独立的 {argument name=\"aspect_ratio\" default=\"4:5\"} 竖版商业海报，无拼贴，无多格布局。使用原创虚构品牌，不得模仿现有品牌的包装、Logo 或广告。文本仅可使用提示词中明确列出的品牌名、主标题和类别；不得编造价格、奖项、规格、日期、产地或标语。图像需达到创意总监审核标准：结构真实、材质可信、排版清晰、无水印。\n\n主题：耳机评测样片。原创品牌 \"{argument name=\"brand_name\" default=\"SONA\"}\"，产品 \"{argument name=\"product_model\" default=\"ARC H1\"}\"，主标题 \"{argument name=\"main_title\" default=\"LISTEN\"}\"。\n\n在奶油白摄影棚中放置一副石墨黑头戴式耳机。耳罩面向镜头，头梁略微后倾，真实的缓冲垫和金属铰链清晰可见。一条哑光钴蓝色实体声波带从左下角进入，宽度由窄变宽，依次穿过左耳罩、头梁后方空间及右侧背景，形成柔和起伏。它不是发光音频波形或装饰曲线，而是具有厚度、边缘和阴影的柔性材质。\n\n构图核心：“产品悬浮于实体声波带上——标题构成声腔。”巨大的压缩字体 \"{argument name=\"main_title\" default=\"LISTEN\"}\" 以六个字符框架的形式排列在场景深处作为背景。耳机和声波带在这些框架前后交替穿插，形成清晰的遮挡关系和空间层次。顶部为品牌 \"{argument name=\"brand_name\" default=\"SONA\"}\"，底部文字仅为 \"{argument name=\"product_model\" default=\"ARC H1\"} / HEADPHONES\"。配色：黑色、暖白色、钴蓝色。直接柔光照明，静物广告品质。\n\n禁止出现人物、舞台灯光、音乐节、EQ UI、频谱图、红色偶像封面、霓虹灯、多余耳机或无意义标签。"
    },
    {
        "id": "mineral-water-refract",
        "title": "冰川矿泉水折射大片",
        "category": "食品饮品",
        "date": "2026-10-19",
        "likes": 628,
        "model": "GPT-Image-2",
        "dimensions": "1024x1280",
        "aspectRatio": "4:5",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/mineral-water-refract.webp",
        "refImageUrl": "/shop-showcase/refs/mineral-water-refract.webp",
        "prompt": "制作一张 4:5 竖版、完成度极高的瓶装矿泉水宣传海报。以“等高线折射谷”作为唯一核心构图，采用略微俯视的垂直视角。一个无标签、结构简约的透明玻璃水瓶竖直立于画面中下方，瓶盖为雾银色金属材质。整个背景铺满极细、等距且连续的冰蓝色水平等高线。线条在靠近瓶身处向内凹陷，形成被瓶身重量压出的柔和峡谷，向远处延伸后恢复平直。线条不得断裂、交叉或产生杂乱的波纹。\n\n水瓶并非悬浮的抠图素材，底部需真实压在浅灰蓝色的矿物表面上，瓶身与线条场处于同一空间。只有透过瓶内清水看到的等高线才会发生真实的折射、轻微放大和水平位移，外部线条保持精准连续。左侧凝结少量自然水珠，右侧带有清晰的高光边缘。整体质感对标高端饮用水广告摄影，杜绝塑料感的 CGI 效果。\n\n将窄体无衬线大标题“{argument name=\"title\" default=\"FLOW\"}”置于上方安静的留白区域，字间距拉宽，颜色为深海军蓝。标题下方仅保留小字“{argument name=\"subtitle\" default=\"MINERAL WATER\"}”。文字不得嵌入瓶身，也不能与线条争夺视觉中心。色彩严格限制在冰蓝、雾白、深海军蓝及少许银色之间。\n\n使用柔和的顶部天光与左后方轮廓光，让瓶身通透而不隐形。整体氛围精准、利落、极简，呈现当代编辑设计风格。采用全不透明的矩形背景覆盖整个画布，不得出现透明像素、黑角、Alpha 蒙版、边缘羽化或不规则裁切。禁止加入山景照片、人物、悬浮水花、冗余文案、现有品牌 Logo 或水印。"
    },
    {
        "id": "protein-drink-studio",
        "title": "能量蛋白饮创意棚拍",
        "category": "食品饮品",
        "date": "2026-11-13",
        "likes": 519,
        "model": "Nano-Banana",
        "dimensions": "1:1",
        "aspectRatio": "1:1",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/protein-drink-studio.webp",
        "refImageUrl": "/shop-showcase/refs/protein-drink-studio.webp",
        "prompt": "创作一张超写实的高端商业产品广告图，主体为一个深海军蓝哑光塑料蛋白饮料瓶。采用 3:4 竖版构图，细节极致细腻，呈现 8K 级画质。\n\n产品外观：\n蓝色瓶身线条流畅、微微倾斜，以四分之三侧面视角呈现。\n整个瓶身覆盖着逼真的冷凝水珠，细小的水滴在影棚灯光下折射出光泽。\n标签上需清晰显示：\"milk & yogurt\"、\"mock up\"、\"protein\" 以及 \"SEPARATED SHADOWS\"。\n\n动态液体效果：\n瓶身周围环绕着醇厚的乳白色牛奶与淡雅米色调交织而成的动感漩涡。打造充满张力的飞溅效果，液体自底部向上涌起，并沿着包装两侧蜿蜒卷曲。将飞溅的水珠定格在半空中，营造高速摄影的视觉冲击力。\n\n装饰元素：\n\n新鲜蓝莓（包含完整果实与切片），错落悬浮于不同景深处。\n精致的绿色薄荷叶，天然纹理清晰可见。\n悬浮的牛奶滴与微小液滴球体，为画面增添层次感与灵动感。\n\n场景与光影：\n背景采用高级渐变色调，由午夜蓝自然过渡至暖琥珀色。点缀柔和模糊的光斑粒子，营造电影般的氛围感。将瓶身置于哑光台面上方，台面留有少许汇聚的牛奶，并投射出自然分离的柔和阴影。\n\n最终品质：\n高端广告摄影质感，材质逼真，字体锐利，产品比例精准，高光富有电影感，阴影控制得当，液体物理细节丰富，画面纯净无瑕。避免出现不必要的视觉畸变、杂乱文字、噪点及失真的人工痕迹。"
    },
    {
        "id": "white-appliance-poster",
        "title": "极简白色家电美学海报",
        "category": "电商主图",
        "date": "2026-11-12",
        "likes": 731,
        "model": "GPT-Image-2",
        "dimensions": "1728x2304",
        "aspectRatio": "3:4",
        "quality": "4k",
        "imageUrl": "/shop-showcase/images/white-appliance-poster.webp",
        "refImageUrl": "/shop-showcase/refs/white-appliance-poster.webp",
        "prompt": "围绕任意主体对象，生成极简信息视觉：以大面积高亮净底建立第一印象，仅保留微弱的纸感或柔雾浅肌理，让空气感与静谧成为主体的一部分。不要填满视觉重心；将主题内容拆分为清晰的上层信息与下层实体锚点：上半部以端正、纤细、书卷气的中文字体编排主标题、副信息与极小字注释，字距疏朗、行高克制，居中的主标题形成庄重的停顿，日期/备注/符号线条以精准的水平秩序辅助阅读；下半部放置由主题语义转化而来的简洁主形体，体量小巧、边缘干净、细节写实但不加修饰，如同落入留白中的安静物证。主体与文字之间保持宽阔的呼吸区，让留白承载高级感、距离感与仪式感，而非暗示内容缺失。色彩从主体的材质、情绪与文化语义中提取：背景占据最大面积并保持明亮清澈，主体色作为低饱和的温柔支撑，文字与结构线使用清晰而不沉重的深色信息层，点缀色仅在关键细节或视觉节点微量出现；整体维持清静、高亮、低噪、色阶干净、对比柔和，避免浑浊、做旧、烟熏与灰黄沉闷。最终效果应如一张经过精密设计的展览公告或产品纪念视觉，一眼看阅读顺序与留白，二眼看主体实体与微小信息，质感克制、明亮、自然、可信。\n\n——————\n制作一张白色小家电 30 周年展览海报，延续清爽留白的信息公告气质，以象牙白为底色、雾银灰文字与一处淡青色细节构成轻冷关系；主形体为一台白色厨房小家电静置于底部居中，上方标题放大居中并以日期横线作为视觉停顿，适用于品牌展场入口与社交媒体预览；比例竖版 3:4。"
    },
    {
        "id": "luxury-chocolate-still",
        "title": "黑巧礼盒奢华静物摄影",
        "category": "食品饮品",
        "date": "2026-11-24",
        "likes": 694,
        "model": "Nano-Banana",
        "dimensions": "3:4",
        "aspectRatio": "3:4",
        "quality": "4k",
        "imageUrl": "/shop-showcase/images/luxury-chocolate-still.webp",
        "refImageUrl": "/shop-showcase/refs/luxury-chocolate-still.webp",
        "prompt": "这是一张明亮且风格化的静物摄影作品，也是一张来自 {argument name=\"product\" default=\"优质巧克力\"} 广告的概念照片，背景为 {argument name=\"background color\" default=\"精致的柔粉色\"}。画面中央是一块包裹在金箔纸中的奢华黑巧克力，包装微微打开，露出光泽诱人的巧克力，放置在一个粉色天鹅绒小垫子上。周围环绕着一套从左上方延伸而下的定制多层玻璃托盘系统。最上层放着完整的可可豆，中间层是烤杏仁碎，底层则是落入精致粉色瓷碗中的巧克力碎块。巧克力块周围的粉色桌面上摆放着各种巧克力原材料：在巧克力块正前方，铺着一张精致的粉色餐巾，上面放着一个装满松露巧克力的大圆盘。旁边有一把金色小勺和叉子。右侧是一个高圆柱形的粉色容器，贴有该巧克力品牌的金色标签。盖子上刻有铭文：“{argument name=\"main text\" default=\"LUXURY CHOCOLATE IS A PREMIUM CHOICE\"}”。侧面写着：“HANDMADE CHOCOLATE, 150 g”，并带有大号字母“LUX”。主盘周围有三个独立的粉色盘子，分别盛放着原材料：一个装有完整可可豆的盘子（最左侧），一个装有焦糖块的小型中央盘，以及一个装有烤杏仁的长盘（最右侧）。桌面上散落着几块巧克力和松露巧克力，最右侧的盘子上整齐地排列着五颗小松露巧克力。图像上及周围有许多文字元素：右上角为白色简洁字体书写的“LUXURY TASTE”。左侧（垂直方向）为“Contact- 1 (800) 555 2020”，听筒上（垂直方向）为“Focus on creativity in photography and video.”。底部中央为“LUXE VISION”。三个圆环交织的标志位于左上角和左下角。柔和而清晰的灯光突显了巧克力和原材料的质感，整体构图经过精心设计，展现了从原始可可到精致成品巧克力的蜕变过程。"
    },
    {
        "id": "beauty-curler-surreal",
        "title": "高定美妆卷发器视觉大片",
        "category": "美妆奢品",
        "date": "2026-11-23",
        "likes": 583,
        "model": "GPT-Image-2",
        "dimensions": "1728x2304",
        "aspectRatio": "3:4",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/beauty-curler-surreal.webp",
        "refImageUrl": "/shop-showcase/refs/beauty-curler-surreal.webp",
        "prompt": "影棚产品摄影，从后方拍摄一位留着 {argument name=\"hair color\" default=\"浅棕色\"} 波浪/卷发的人，发型呈现出蓬松的大卷，视角从后脑勺延伸至肩膀。多个相同的 {argument name=\"product\" default=\"上传照片中的产品\"} 管体像超大号魔术贴卷发筒一样插入头发中，散布在头部的各个卷发之间，大约可见 3-4 个管体，营造出一种趣味且超现实的“产品即卷发筒”概念。人物穿着一件纯 {argument name=\"shirt color\" default=\"绿色\"} 的立领上衣/衬衫。背景为平整、纯色的柔和橄榄绿影棚背景，与服装的色调相呼应。均匀柔和的影棚布光，阴影极少，呈现干净的商业美妆摄影质感，色调略微去饱和并带有暖色调。构图居中且为竖构图，从中肩部向上紧凑裁剪，不露脸，仅展示后脑勺和头发。照片级真实感，高端美妆/化妆品广告风格，长宽比 3:4。"
    },
    {
        "id": "summer-skincare-shoot",
        "title": "清透玻尿酸护肤品商拍",
        "category": "美妆奢品",
        "date": "2026-11-22",
        "likes": 912,
        "model": "Nano-Banana",
        "dimensions": "3:4",
        "aspectRatio": "3:4",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/summer-skincare-shoot.webp",
        "refImageUrl": "/shop-showcase/refs/summer-skincare-shoot.webp",
        "prompt": "超写实夏季护肤品产品摄影，展示一款名为“{argument name=\"product name\" default=\"Golden Glow - Bronzing Elixir\"}”的古铜色美黑精华液，长方形哑光瓶身，呈 {argument name=\"bottle tone\" default=\"温暖的阳光古铜色\"}，配有简洁的白色瓶盖。瓶身斜放在湿润的沙滩上，柔和的海浪轻轻拂过，细腻的海沫和细小气泡环绕在瓶底，水流部分覆盖在标签上，浅滩清澈的水面下可见细腻的沙质纹理，金色的阳光投射出自然的亮光与柔和的阴影，高细节的水波纹和逼真的泡沫图案，清新的夏季美学，极简干净的品牌标识居中且清晰，温暖的黄金时刻海滩光影，电影级俯拍平铺构图，湿润表面的自然反射，编辑级美妆广告风格，超高细节，8K 照片级真实感，柔和暖色调，奢华护肤品广告，长宽比 4.5"
    },
    {
        "id": "oriental-tea-poster",
        "title": "新中式东方茶饮商业海报",
        "category": "海报创意",
        "date": "2026-10-19",
        "likes": 765,
        "model": "GPT-Image-2",
        "dimensions": "1024x1280",
        "aspectRatio": "4:5",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/oriental-tea-poster.webp",
        "refImageUrl": "/shop-showcase/refs/oriental-tea-poster.webp",
        "prompt": "输出一张 4:5 竖版商业海报，不要拼贴，不要多宫格。使用原创虚构品牌，不得模仿现有品牌的包装、标志或广告。文字仅限提示词中明确列出的品牌名、主标题和品类；不得添加价格、奖项、参数、日期、产地或宣传语。画面完成度须达到可供创意总监审核的标准：结构写实、材质可信、排版清晰、无水印。\n\n主题：东方茶品鉴样品。原创品牌“岚虚”，产品“岩茶”（Yancha），主标题“山田入盏”。\n\n一张暖白色宣纸长卷自底部向上折叠为三折高度不一的页面，形似抽象山脊，同时保留真实纸张的厚度、纤维与折痕。最底层放置一把深褐色小茶壶，中层放置一只白瓷茶杯，最高层仅放几片干岩茶叶；物体比例写实且互不重叠。\n\n核心构图：“折页相连—山路层叠—茶烟贯通”。一缕琥珀色茶烟自壶嘴升起，沿着连接茶杯的折叠山路蜿蜒而行，宛如克制的写意水墨笔触，带有局部浓淡变化，但不构成具体文字或龙凤图案。主标题“山田入盏”以现代宋体在右侧留白处竖向排列，顶部小字“岚虚”，底部小字“岩茶”。配色方案：暖白、岩褐、茶汤琥珀色及极少量墨黑。\n\n画面中不得出现人物、古装、真实茶室场景、满屏风景、大幅书法、金色边框、禅意陈词滥调、复杂包装或多图拼贴。"
    },
    {
        "id": "luxury-still-campaign",
        "title": "轻奢腕表珠宝静物大片",
        "category": "美妆奢品",
        "date": "2026-11-20",
        "likes": 1024,
        "model": "Nano-Banana",
        "dimensions": "3:4",
        "aspectRatio": "3:4",
        "quality": "4k",
        "imageUrl": "/shop-showcase/images/luxury-still-campaign.webp",
        "refImageUrl": "/shop-showcase/refs/luxury-still-campaign.webp",
        "prompt": "[产品与广告信息]\n- 吸引力文案：{argument name=\"appeal copy\" default=\"精致之选\"}\n- 品牌文案：{argument name=\"brand copy\" default=\"匠心打造，相伴一生\"}\n- 目标产品：{argument name=\"products\" default=\"真皮钱包与腕表\"}\n\n[质量、效果与构图]\n- 风格：适用于高端奢侈品牌目录或奢侈品杂志内页的静物产品摄影。\n- 主体：将 {argument name=\"products\" default=\"真皮钱包与腕表\"} 置于深色复古皮革或高质感深色纹理之上。细腻呈现彰显匠心工艺的细节（如缝线或金属拉丝工艺）。\n- 光影与色彩：以深棕色、黑色和黄铜金为基调。采用温暖的琥珀色侧光，营造经典且厚重的阴影效果。\n- 文字排版（适用于 GPT-image / Nano Banana Pro）：使用纤细的金色字体，将文案“{argument name=\"appeal copy\" default=\"精致之选\"}”与“{argument name=\"brand copy\" default=\"匠心打造，相伴一生\"}”以排版形式巧妙地置于画面中视觉平衡的位置。\n\n[严格布局与输出限制（必填）]\n- 输出成品平面 2D 设计，填满整个画布。允许包含上述描述的场景元素（墙壁、房间、阴影）。严禁使用海报样机效果：不得出现相框、墙上海报或桌上海报的拍摄视角，画面边缘不得有透视变形或投影。\n\n- 宽高比：--ar 3:4"
    },
    {
        "id": "raspberry-shell-product",
        "title": "果萃精华莓果微距商拍",
        "category": "美妆奢品",
        "date": "2026-11-19",
        "likes": 486,
        "model": "Nano-Banana",
        "dimensions": "3:4",
        "aspectRatio": "3:4",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/raspberry-shell-product.webp",
        "refImageUrl": "/shop-showcase/refs/raspberry-shell-product.webp",
        "prompt": "工作室产品摄影，{argument name=\"product\" default=\"上传照片中的产品\"} 被包裹在一个超写实的超大树莓横截面内，树莓被分成两半，像保护壳一样包裹并托住产品，产品居中放置，轻微悬浮并带有柔和的接触阴影；树莓表面呈现出光泽且覆盖着露珠的独立小核果，可见果汁真实地滴落在产品上，细节处可见细小的绒毛和水珠，超写实 CGI 产品摄影风格，高端商业广告质感，柔和的漫射工作室灯光，带有微妙的轮廓光，无缝浅灰色工作室背景，带有微妙的渐变，竖构图，简洁极简，除非是产品包装本身的一部分，否则不添加任何文字覆盖。"
    },
    {
        "id": "pink-drink-macro",
        "title": "莓果苏打冰饮微距广告",
        "category": "食品饮品",
        "date": "2026-11-18",
        "likes": 547,
        "model": "GPT-Image-2",
        "dimensions": "2160x3840",
        "aspectRatio": "9:16",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/pink-drink-macro.webp",
        "refImageUrl": "/shop-showcase/refs/pink-drink-macro.webp",
        "prompt": "一张照片级逼真的特写，主体为一个 {argument name=\"container\" default=\"高挑、晶莹剔透的圆柱形玻璃杯\"}，里面盛着 {argument name=\"drink color\" default=\"鲜艳的半透明粉色\"} 果饮和几块不规则的大冰块。细小的气泡和细腻的泡沫自然地聚集在表面，冰块和玻璃杯上可见凝结的水珠和细小液滴。柔和的漫射日光照亮了饮品，在冰块中形成了美丽的粉色倒影和逼真的折射效果。{argument name=\"background\" default=\"极简干净的白色背景，带有柔和模糊的产品/包装背景\"}，浅景深，优雅的饮品摄影，微距细节，自然高光，逼真的玻璃畸变，清晰对焦，高端商业摄影，竖构图，8K，超写实"
    },
    {
        "id": "olive-canvas-backpack",
        "title": "机能蜡帆布双肩包棚拍",
        "category": "电商主图",
        "date": "2026-10-31",
        "likes": 438,
        "model": "GPT-Image-2",
        "dimensions": "2304x1728",
        "aspectRatio": "4:3",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/olive-canvas-backpack.webp",
        "refImageUrl": "/shop-showcase/refs/olive-canvas-backpack.webp",
        "prompt": "一张高分辨率产品照片，展示了一款深橄榄绿色蜡帆布卷口双肩包。背包正面饰有两条垂直的棕褐色皮革绑带，搭配方形黄铜扣，下方设有一个横向拉链口袋，配有黄铜拉链头。顶部中央可见同材质的织物提手。背包直立放置于浅米色石材台面上，背景为素雅的奶油色纹理墙面。柔和的漫射自然光从左侧照亮整个画面，在右侧投下淡淡的阴影。"
    },
    {
        "id": "vr-headset-exploded",
        "title": "空间头显爆炸结构海报",
        "category": "产品营销",
        "date": "2026-11-16",
        "likes": 889,
        "model": "GPT-Image-2",
        "dimensions": "1024x1536",
        "aspectRatio": "2:3",
        "quality": "4k",
        "imageUrl": "/shop-showcase/images/vr-headset-exploded.webp",
        "refImageUrl": "/shop-showcase/refs/vr-headset-exploded.webp",
        "prompt": "{\n  \"type\": \"产品爆炸视图海报\",\n  \"subject\": \"VR 头显\",\n  \"style\": \"简洁的高科技 3D 渲染，摄影棚灯光，发光装饰\",\n  \"background\": \"{argument name=\"background color\" default=\"柔和的紫蓝色渐变\"}\",\n  \"header\": {\n    \"logo\": \"∞ {argument name=\"product name\" default=\"Meta Quest 3\"}\",\n    \"subtitle\": \"{argument name=\"main catchphrase\" default=\"以全新的结构，重塑全新的现实。\"}\"\n  },\n  \"layout\": {\n    \"centerpiece\": \"VR 头显的垂直堆叠爆炸视图，展示了 9 层不同的内部组件：外壳、摄像头传感器、带芯片的主板、Pancake 透镜、内部框架、电池组、侧带、顶部头带和面部接口衬垫。\",\n    \"callout_labels\": {\n      \"count\": 8,\n      \"left_side\": [\n        \"Snapdragon® XR2 Gen 2\\n卓越的处理性能，带来实时沉浸体验。\",\n        \"可调节 IPD 机构\\n为广大用户提供舒适的佩戴感。\",\n        \"精密设计的头带\\n追求舒适与稳定的工程学设计。\"\n      ],\n      \"right_side\": [\n        \"前面板\\n精致的设计与优化的重量平衡。\",\n        \"追踪摄像头\\n实现高精度的位置追踪与环境感知。\",\n        \"Pancake 透镜\\n轻薄设计，提供广阔视野与清晰画质。\",\n        \"高性能电池\\n优化电源设计，支持长时间续航。\",\n        \"柔软的面部接口\\n确保长时间佩戴依然舒适。\"\n      ]\n    },\n    \"footer\": {\n      \"left_text_block\": {\n        \"headline\": \"{argument name=\"bottom headline\" default=\"体验，源于结构的进化。\"}\",\n        \"body\": \"每一个零件都蕴含着支撑沉浸式体验的前沿科技与匠心设计。Meta Quest 3 从内部构建未来，为您带来超乎想象的体验。\"\n      },\n      \"right_logo\": \"∞ Meta\"\n    }\n  }\n}"
    },
    {
        "id": "matte-keycap-macro",
        "title": "客制化哑光键帽微距",
        "category": "电商主图",
        "date": "2026-11-15",
        "likes": 392,
        "model": "GPT-Image-2",
        "dimensions": "1280x1024",
        "aspectRatio": "5:4",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/matte-keycap-macro.webp",
        "refImageUrl": "/shop-showcase/refs/matte-keycap-macro.webp",
        "prompt": "一张高角度特写的工作室照片，展示了一个放置在干净白色表面上的单个哑光黑色机械键盘键帽。该键帽为大尺寸矩形修饰键（类似空格键或 Shift 键），边缘略带圆润，表面具有细微纹理。键帽顶部中央深度雕刻有时尚现代无衬线字体的“B.AI”文字。键帽顶面四角可见四个小银色螺丝，增添了工业细节感。柔和漫射的光线在键帽底部周围形成轻柔阴影，突出了其在极简背景下的立体形态。"
    },
    {
        "id": "boutique-flatlay-grid",
        "title": "高质感配饰平铺九宫格",
        "category": "产品营销",
        "date": "2026-11-14",
        "likes": 615,
        "model": "Nano-Banana",
        "dimensions": "1:1",
        "aspectRatio": "1:1",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/boutique-flatlay-grid.webp",
        "refImageUrl": "/shop-showcase/refs/boutique-flatlay-grid.webp",
        "prompt": "[品牌/产品信息]\n- 品牌名称：{argument name=\"brand name\" default=\"{brandName}\"}\n- 系列名称：{argument name=\"collection\" default=\"{collection}\"}\n- 典型商品价格：{argument name=\"item price\" default=\"{backpackPrice}\"}\n\n[图像质量、呈现与构图规范]\n- 风格：适用于日本时尚/生活方式品牌电商网站的极简且精致的 Lookbook 照片。\n- 构图：在自然光照射的摄影棚内，将服装单品（包袋、外套、鞋履等）整齐地平铺或有序排列在硬木地板或水泥地面上。\n- 排版布局（适用于 GPT-image / Nano Banana Pro）：在画布角落隐约呈现品牌名称 {argument name=\"brand name\" default=\"{brandName}\"}、{argument name=\"collection\" default=\"{collection}\"} 文字以及价格标注 {argument name=\"item price\" default=\"{backpackPrice}\"}，并使用超细字体。\n- 灯光/色彩：如阴天自然光般柔和，低对比度，以大地色系（米色、橄榄绿、炭灰色、灰白色）为主的沉稳色调。\n\n[布局与输出的严格限制（强制性）]\n- 输出成品设计本身，并填满整个画布。设计内部的背景和场景描绘（墙壁、空间、阴影）可遵循正文中的说明。\n- 禁止事项：带相框的海报照片、贴在墙上的海报照片、放置在桌子或纸张上的样机照片、纸张边缘的透视变形或投影。\n- 输出成品 2D 平面设计本身，并填满整个画布。允许包含上述描述的场景元素（墙壁、房间、阴影）。绝对禁止任何海报样机效果：不得出现相框、不得出现贴在墙上或放在桌上的照片、不得出现艺术品边缘的透视变形或投影。\n\n- 宽高比：\"--ar 1:1\" 或 \"--ar 4:3\""
    },
    {
        "id": "premium-yogurt-ad",
        "title": "浓醇希腊酸奶商业广告",
        "category": "食品饮品",
        "date": "2026-11-13",
        "likes": 472,
        "model": "Nano-Banana",
        "dimensions": "3:4",
        "aspectRatio": "3:4",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/premium-yogurt-ad.webp",
        "refImageUrl": "/shop-showcase/refs/premium-yogurt-ad.webp",
        "prompt": "标题：\n高端希腊酸奶产品商业广告项目\n\n格式：\n• 单页高端项目\n• 3:4 竖屏比例\n• 高端乳制品营销活动\n• 8 个电影级产品特写场景\n• 产品始终作为视觉核心\n• 豪华广告代理商演示风格\n\n页眉：\n• 优雅简洁的排版\n• 信息卡片：\n  - 时长：{argument name=\"duration\" default=\"20 秒\"}\n  - 风格：新鲜美食商业广告\n  - 产品：{argument name=\"product name\" default=\"希腊水果酸奶\"}\n  - 音频：勺子 + 奶油质感 ASMR\n• 为什么这种风格有效部分\n• {argument name=\"color aesthetic\" default=\"白色、柔粉色和浆果红美学\"}\n• 简约的水果灵感装饰元素\n\n项目：\n1. 高端酸奶杯放置在冰镇大理石上，配以新鲜浆果\n2. 极致微距拍摄酸奶盖被揭开的过程\n3. 勺子进入浓郁的奶油酸奶中\n4. 勺子舀起顺滑有光泽的酸奶\n5. 新鲜草莓块掉入酸奶中\n6. 浆果泥在奶油酸奶中旋转\n7. 极致微距展示浓稠的酸奶质地和水果块\n8. 最终产品定格画面，包含酸奶杯、浆果和优雅的勺子构图\n\n每个面板：\n• 场景编号\n• 时长标签\n• 镜头方向\n• 视觉效果\n• 动作\n• 产品细节\n\n镜头：\n极致微距、慢动作水果掉落、奶油质地特写、俯视构图、平滑的勺子移动、浅景深、电影级主角构图。\n\n风格：\n超写实乳制品美食摄影、浓郁奶油质感、逼真的水果块、光泽浆果漩涡、冰镇冷凝水珠、柔和的高端光影、简洁包装、豪华食品广告、8K 分辨率。"
    },
    {
        "id": "rain-street-fashion",
        "title": "雨夜高定街头风衣大片",
        "category": "服饰穿搭",
        "date": "2026-11-14",
        "likes": 798,
        "model": "GPT-Image-2",
        "dimensions": "2160x3840",
        "aspectRatio": "9:16",
        "quality": "4k",
        "imageUrl": "/shop-showcase/images/rain-street-fashion.webp",
        "refImageUrl": "/shop-showcase/refs/rain-street-fashion.webp",
        "prompt": "生成一张超写实的奢华街头风格时尚大片，主角是一位 20 多岁的英俊青年男子。他留着自然打理的深色发型，下颌线硬朗分明，五官精致立体，皮肤纹理真实细腻，神情从容自信。\n\n姿势与构图：\n\n在雨天的繁华都市街道中央，他姿态自然地站立，单手将一把巨大的透明圆顶雨伞举过头顶。身体微微朝向镜头，头部则转向画面右侧，目光投向远方，神情沉静而若有所思。另一只手随意拎着一只线条利落的黑色皮质手提包。采用竖版全身时尚大片的构图方式，完整呈现他的全身，并保持与参考图一致的拍摄角度、人物位置与透视关系。\n\n服装与造型：\n\n内搭一件质感高级的奶油色高领针织毛衣，外穿一件奶油色与炭灰色拼接的短款飞行员夹克，夹克上饰有精致的黑色植物与复古花卉图案。这件夹克版型微廓，带有绗缝填充质感，立领设计，并点缀着低调的黑色细节。下身搭配一条优雅宽松的象牙白阔腿西装裤，垂坠感流畅，剪裁利落干净。脚踩一双低调奢华的鞋履，大部分被裤管遮挡，若隐若现。\n\n雨伞与配饰：\n\n一把巨大的透明雨伞，配有弧形黑色伞柄和纤细的黑色金属伞骨，清透的伞面上散落着逼真的雨滴与水珠。他在胸前高度自然地握着伞柄。另一只手随意垂下，拎着一只极简风格的黑色皮质手提包。\n\n环境与背景：\n\n细雨绵绵的欧式城市高端商业街。建筑立面典雅考究，沿街是宽大的玻璃橱窗，透出温暖的琥珀色室内灯光；湿润的路面倒映着四周的光影，背景中有几位撑着深色雨伞的行人。周围的人群需保持自然的虚化效果，并带有轻微的动态模糊，营造出电影般的流动感，同时确保男性主体绝对清晰锐利。\n\n摄影与光影：\n\n使用专业级 Canon EOS R5 相机搭配 85mm 人像镜头拍摄，浅景深效果。光线由自然的阴天漫射光与店铺橱窗的暖光交织而成，反射效果逼真，高光控制细腻，面料纹理清晰可见，雨滴质感真实，整体呈现电影级调色。这是一张顶级奢华时尚杂志大片，散发着低调内敛的“静奢风”美学，采用高级中性色调，具备极致的照片级写实效果。\n\n画幅比例：9:16 竖版人像。\n\n请保留参考图的整体构图、雨伞位置、全身取景范围、服装轮廓、雨天都市氛围、背景行人的动态以及优雅的大片质感。无文字，无 Logo，无水印。"
    },
    {
        "id": "silk-dress-picnic",
        "title": "锈红真丝连衣裙外拍",
        "category": "服饰穿搭",
        "date": "2026-11-11",
        "likes": 653,
        "model": "Nano-Banana",
        "dimensions": "3:4",
        "aspectRatio": "3:4",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/silk-dress-picnic.webp",
        "refImageUrl": "/shop-showcase/refs/silk-dress-picnic.webp",
        "prompt": "创作一组以 {argument name=\"lighting\" default=\"温暖的午后阳光\"} 为基调的时尚大片，场景设定在 {argument name=\"location\" default=\"宁静的草地\"} 上，四周环绕着远处的树木。在草地上随意铺开超大号的奶油色和灰褐色毯子，呈现出自然褶皱而非刻意摆放的效果。一位成年女性舒适地趴在毯子中央，身体在画面中横向延伸。她用双前臂支撑身体，一只手轻轻托着下巴。双小腿向后弯曲，角度略有不同，呈现出放松且随性的轮廓。她神情平静而自信，直视镜头。让她身穿一件 {argument name=\"dress style\" default=\"修身铁锈红丝绸中长裙\"}，裙身带有柔和的植物印花、细肩带、柔和的领口设计，以及高侧开叉，使面料能自然地垂落在弯曲的腿部周围。腰部和臀部保持修身剪裁，而非宽松的波西米亚风格。搭配层叠的精致金项链、手链和脚链。发型设计为松散的低盘发，脸颊两侧垂下几缕柔和的卷发。在她周围布置丰富的野餐场景，无需过于整洁：一个打开的柳条篮、盛放着多彩咸味菜肴的小金属碗、面包、水果、香草、水杯、折叠的纺织品以及一个装满干花的编织篮。食物主要聚集在前景和两侧，与人物主体保持明显的空间感。拍摄视角为垂直构图，略高于毯子高度，确保面部清晰，前景的陈设营造出景深感。使用柔和的黄金时刻自然光，色调以柔和的绿色、温暖的铁锈红、奶油色、银色和柳条色为主，带有细腻的胶片颗粒感和适度的景深。最终画面应呈现出丰盈、慵懒且静谧迷人的质感，仿佛一个不知不觉已持续许久的午后时光。"
    },
    {
        "id": "mens-editorial-shoot",
        "title": "极简男士西装杂志大片",
        "category": "服饰穿搭",
        "date": "2026-11-28",
        "likes": 521,
        "model": "GPT-Image-2",
        "dimensions": "1024x1024",
        "aspectRatio": "1:1",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/mens-editorial-shoot.webp",
        "refImageUrl": "/shop-showcase/refs/mens-editorial-shoot.webp",
        "prompt": "时尚杂志风格摄影，主体为 {argument name=\"subject\" default=\"一位留着凌乱深色卷发的年轻男子\"}，拥有古铜色橄榄肤色、轮廓分明的下颌线、短茬胡须和八字胡、浓密的深色眉毛以及棕色眼睛，佩戴着一副微微下移的深色太阳镜。他身穿 {argument name=\"outfit\" default=\"一件栗色短袖 Polo 衫\"}，将其束进宽腿米色/灰白色长裤中，系着棕色编织皮带，脚穿棕色流苏乐福鞋。他侧身站立，身体前倾，一只手撑在木制吧台凳的座面上，头部向下倾斜。{argument name=\"background\" default=\"简约柔和的中性灰摄影棚背景\"}，柔和均匀的摄影棚布光，极简主义高端时尚广告审美，使用中画幅相机拍摄，浅景深，干净的商业质感。"
    },
    {
        "id": "red-cap-closeup",
        "title": "潮牌红色棒球帽特写",
        "category": "服饰穿搭",
        "date": "2026-11-27",
        "likes": 464,
        "model": "Nano-Banana",
        "dimensions": "3:4",
        "aspectRatio": "3:4",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/red-cap-closeup.webp",
        "refImageUrl": "/shop-showcase/refs/red-cap-closeup.webp",
        "prompt": "超写实的时尚美妆特写，模特佩戴 {argument name=\"headwear\" default=\"红色棒球帽\"} 并身穿配套的 {argument name=\"apparel\" default=\"红色连帽衫\"}。构图：从鼻尖到额头的紧凑人像特写，帽子和双眼充满画面。焦点：刺绣 Logo 完美居中于模特双眼上方，缝线细节和纹理深度清晰可见。姿势：模特双手轻握连帽衫领口，营造出细腻的布料褶皱。光影：柔和的正面摄影棚光线，在颧骨和帽檐下形成淡淡的阴影轮廓。背景：极简的暖色调摄影棚背景，呈现象牙色至米色的渐变。氛围：大胆、自信，具有高级时装大片的质感。画质：超清晰的布料细节，电影级写实感，浅景深，无文字，无品牌遮盖。"
    },
    {
        "id": "korean-fashion-look",
        "title": "韩系通勤穿搭种草大片",
        "category": "服饰穿搭",
        "date": "2026-11-17",
        "likes": 811,
        "model": "GPT-Image-2",
        "dimensions": "1024x1024",
        "aspectRatio": "1:1",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/korean-fashion-look.webp",
        "refImageUrl": "/shop-showcase/refs/korean-fashion-look.webp",
        "prompt": "【整体风格】\n\n3:4 竖构图，单幅独立画面，超写实韩式成年女性高级感时尚人像摄影，清冷优雅的成熟气质，现代高层公寓落地窗场景，奶油白与冷灰色调，柔和自然窗光，真实相机摄影质感。\n\n【面部特征】\n\n一位 23 至 25 岁的东亚成年美女，精致小巧的鹅蛋脸，下颌线柔和流畅，下巴小巧圆润，清透冷白皮，泛着淡淡的玫瑰粉腮红。\n\n深灰棕色杏眼，自然双眼皮，睫毛纤长卷翘，浅粉棕色眼影，眼线微微上扬。\n\n鼻梁纤细挺直，鼻头小巧自然，双唇饱满柔软，呈玫瑰豆沙粉色，带有自然的湿润光泽。\n\n头部微侧，目光望向画面左侧窗外，神情安静、清冷、优雅，保留真实的皮肤细微纹理。\n\n【发型 - 核心】\n\n浓密蓬松的深黑茶色及腰长发，带有自然的深巧克力棕光泽。\n\n头顶自然蓬松，侧分发缝，额前有几缕细碎发丝自然垂落。\n\n两侧长发呈现柔和宽松的大弧度波浪卷，部分披散在胸前，其余长发沿背部自然垂落。\n\n保留真实的根根分明发丝、自然蓬松感以及柔和的深棕色反光。\n\n【服装与配饰】\n\n身穿一件奶油白、浅象牙色的真丝缎面细吊带长裙。\n\n极细吊带，领口采用柔和自然垂坠的荡领设计，在胸前形成轻微的真丝褶皱。\n\n裙身修身但自然垂落，腰部微收，裙摆延伸至膝盖以下。\n\n真丝面料泛着柔和的珍珠白光泽，具有自然垂坠感和真实的细腻褶皱。\n\n佩戴小巧的白色珍珠耳环、极细的银色锁骨链以及精致的银手镯。\n\n【姿态 - 核心】\n\n人物站在高层公寓的巨大落地窗旁，身体向镜头方向转动约 30 至 45 度。\n\n腰部微侧，上半身自然挺直，双肩放松。\n\n画面左侧的手臂自然向外伸展，手掌轻轻搭在横向窗框上，手指舒展。\n\n另一只手自然弯曲，轻放在腰腹附近。\n\n头部转向画面左侧，下巴微收，目光望向窗外远处的城市建筑。\n\n长发沿肩背自然垂落，整体姿态优雅松弛，充满现实生活中倚窗休憩的氛围感。\n\n【背景环境】\n\n现代高层公寓室内，大面积落地玻璃窗，深灰色金属窗框，浅灰白色墙面。\n\n窗外是密集的现代城市高层住宅楼和玻璃幕墙建筑。\n\n画面左侧可见近处的一栋浅灰白色住宅楼，窗户、阳台和建筑结构清晰可辨。\n\n画面右侧远处是笼罩在灰蓝色薄雾中的高楼天际线，城市景观具有自然的空间纵深感。\n\n窗边挂着浅色窗帘，整体室内环境干净、安静、简约。\n\n【镜头与光影】\n\n3:4 竖构图，等效 35-50mm 人像镜头，平视视角，人物位于画面中心偏右位置。\n\n中景构图，呈现头部、上半身、双手以及裙身至大腿区域。\n\n柔和的阴天自然光从画面左侧的大窗户照入，均匀照亮人物的面部、肩膀、锁骨和真丝长裙。\n\n肌肤呈现自然的冷白质感，保留柔和阴影。\n\n深黑茶色长发带有细腻的自然反光，奶油白真丝长裙呈现出柔和的银白色高光和真实的面料褶皱。\n\n窗外建筑受薄雾影响，呈现低对比度的冷灰色调，但依然保留了清晰的建筑结构。\n\n整体采用低饱和度的奶油白与浅灰蓝色调，曝光柔和自然，带有轻微的光学柔焦效果，保留真实摄影的景深与细腻的相机颗粒感。\n\n【反向提示词】\n\n动漫，插画，3D 渲染，CG 假脸，塑料皮肤，过度磨皮，夸张网红脸，眼睛异常大，下巴过尖，五官错位，假发套，头发打结毛躁，僵硬卷发，多余手指，手掌变形，肩膀脱臼，身体比例异常，真丝面料变成塑料质感，衣物穿模，窗框透视错误，建筑结构畸形，城市背景过度模糊，严重过曝，强 HDR，过度锐化，明显 AI 感，文字，水印，LOGO，拼贴画。"
    },
    {
        "id": "minimal-geo-poster",
        "title": "极简几何构图品牌海报",
        "category": "海报创意",
        "date": "2026-11-27",
        "likes": 604,
        "model": "GPT-Image-2",
        "dimensions": "1728x2304",
        "aspectRatio": "3:4",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/minimal-geo-poster.webp",
        "refImageUrl": "/shop-showcase/refs/minimal-geo-poster.webp",
        "prompt": "请将我上传的每一张照片分别制作成一张独立的高端极简海报，不要将多张图片拼合在一起。\n\n采用 3:4 竖版构图，上下区域严格各占画面高度的 50%。\n\n上半部分保留原图的主体形态、真实质感、自然光影与色彩氛围，仅做轻微的杂志摄影级调色。背景可顺应比例自然延展，但切勿拉伸、变形或改动主体。\n\n下半部分以米色为底，提取主体最具辨识度的轮廓，用简洁的几何图形、平涂色块与细线条重新演绎。色彩直接取自原图；省去繁杂细节，但务必保留一眼即识的核心特征。\n\n大面积留白，主体居中，构图克制且均衡。可点缀少量英文标题、数字或年份。整体需呈现国际设计工作室及艺术展海报的水准：现代、静谧、富有艺术感。避免写实插画风、卡通感、廉价矢量感、电商风以及模板化痕迹。"
    },
    {
        "id": "art-photo-poster",
        "title": "先锋艺术摄影杂志海报",
        "category": "海报创意",
        "date": "2026-11-27",
        "likes": 539,
        "model": "Nano-Banana",
        "dimensions": "3:4",
        "aspectRatio": "3:4",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/art-photo-poster.webp",
        "refImageUrl": "/shop-showcase/refs/art-photo-poster.webp",
        "prompt": "使用上传的照片，创作一张 3:4 竖版艺术摄影双联画海报。画面仅由上下两个等高的区域构成，水平分割线固定在画布总高度的 50% 处，无边框、无间隙。\n\n上半部分完整呈现原始摄影作品：保留主体的身份特征、数量、姿态、结构、关键物体关系、自然光影与色彩。仅作克制的杂志级摄影调色；允许轻微裁切或背景延展，但不得拉伸人物或改变动作。上半部分不添加任何文字或装饰。\n\n下半部分创作“暖灰胶片折页”摄影拼贴：以干净平整、近乎纯白的浅暖灰色 #F6F3ED 为底色。保留真实的摄影颗粒感、细腻的明暗过渡与镜面反光。将图像转化为低饱和度的暖灰、银灰、烟褐色调，并透出淡淡的原始色彩残影。高光略微褪去，暗部保留细节。避免黑白阈值化、浓重的复古棕褐滤镜以及卡通化风格。仅在图像切片内部保留细腻的胶片颗粒与极淡的扫描纹理；留白区域保持纯净。\n\n将主体及必要环境拆分为 {argument name=\"slice count\" default=\"7\"} 个细长的摄影切片，采用垂直或微倾的长条形态，而非横向锯齿状碎条。中间 3 个切片组合成清晰可辨的核心主体，左右两侧各 2 个切片以小角度向外展开，宛如一组铺开的影像折页。切片须保持平面摄影图像的质感；切勿生成实体书、3D 纸雕、折纸模型或立体物件。相邻切片轻微交叠，仅最外侧两个切片带有极淡的摄影重影，营造时光流逝之感。中心主体必须清晰，不可将多张面孔或手部堆叠成新的畸形。切片间的细微缝隙由纸张底色自然透出，无需添加轮廓线、折痕线或投影。\n\n整体拼贴应形成一个连贯、重心偏低、略带不对称的水平聚落，宽度约占整个画布的 55-60%，高度不超过下半部分高度的 40%。视觉重心位于下半部分高度约 65% 的位置。上方留出大面积静谧的空白，左右两侧保持宽阔的留白。不要将切片放大至填满整个版面。保留主体最关键的识别轮廓；次要背景可以省略。照片中重要的物品及其与主体的关系必须清晰可读。\n\n整体呈现应具备安静、克制的高级编辑类摄影气质，带有一丝老胶片的记忆感。禁止添加胶带、印章、贴纸、图标、色块、边框、散落碎片、满版纹理、梦幻柔焦、矢量扁平插画，或丧失摄影质感的表现形式。"
    },
    {
        "id": "light-projection-poster",
        "title": "光影轮廓投影创意海报",
        "category": "海报创意",
        "date": "2026-10-19",
        "likes": 493,
        "model": "GPT-Image-2",
        "dimensions": "1024x1280",
        "aspectRatio": "4:5",
        "quality": "2k",
        "imageUrl": "/shop-showcase/images/light-projection-poster.webp",
        "refImageUrl": "/shop-showcase/refs/light-projection-poster.webp",
        "prompt": "创作一张 4:5 竖版高端台灯宣传海报。核心构图采用“光束字母槽”设计。画面左下方放置一盏极简金属台灯，灯杆纤细，搭配哑光深红色半圆柱形灯罩，逼真的电源线沿桌面自然延伸。灯头向右上方投射出暖白色锥形光束，光斑边缘清晰但不过于锐利。\n\n四块深靛蓝色哑光薄板在画面中央等距垂直排列。薄板本身不印任何文字；只有当光束穿过四块板上精确的镂空切口时，后方暖灰色墙面上的投影才会拼出完整的单词“{argument name=\"word\" default=\"BEAM\"}”。每个字母均由光线投射而成，而非贴在墙上的普通发光字体。光束穿过不同切口后，宽度会产生细微变化，并呈现真实的柔和边缘。薄板边缘的高光需克制处理，表面保留清晰的投影方向感。\n\n除标题外，仅在右下角添加小字信息“{argument name=\"subtitle\" default=\"ARC LAMP / LIGHT SHAPED BY FORM\"}”。不使用任何图标、参数卡片或装饰线条。色彩严格限定为深靛蓝、哑光红、暖灰与暖白光。\n\n整体呈现静谧的室内夜景摄影质感。台灯材质需逼真写实。光学关系必须严谨：光源、镂空切口与墙面投影须处于同一直线上。构图简洁且富有空间纵深感。背景为覆盖整个画布的不透明矩形，无透明像素、无黑角、无 Alpha 蒙版、无边缘羽化。不得出现霓虹灯牌、舞台烟雾、赛博朋克元素、人物、现有品牌 Logo 或水印。"
    }
];

export const SHOWCASE_VIDEO_CASES: ShowcaseVideoCase[] = [
    {
        "id": "drama-ceo-story",
        "title": "逆袭总裁·都市短剧带货",
        "category": "短剧带货",
        "duration": "00:39",
        "date": "2026-12-18",
        "likes": 1248,
        "description": "前3秒霸总反转冲突切入，雨夜情感张力递进，自然植入核心好物与品牌收口。",
        "coverUrl": "/shop-showcase/videos/drama-ceo-story-poster.webp",
        "videoUrl": "/shop-showcase/videos/drama-ceo-story-1080p.mp4"
    },
    {
        "id": "drama-suspense-hook",
        "title": "大漠竞速·剧情悬念大片",
        "category": "短剧带货",
        "duration": "00:44",
        "date": "2026-12-16",
        "likes": 936,
        "description": "电影级沙漠史诗开场引出悬念，无缝切入高燃竞速与物理特效高光，拉满完播率。",
        "coverUrl": "/shop-showcase/videos/drama-suspense-hook-poster.webp",
        "videoUrl": "/shop-showcase/videos/drama-suspense-hook-1080p.mp4"
    },
    {
        "id": "pain-street-solve",
        "title": "街头痛点·三秒反转种草",
        "category": "痛点解决",
        "duration": "00:39",
        "date": "2026-12-15",
        "likes": 1104,
        "description": "真实街头争执痛点秒抓眼球，接趣味情绪记忆点与丝滑形态对比，最终回归居家松弛体验。",
        "coverUrl": "/shop-showcase/videos/pain-street-solve-poster.webp",
        "videoUrl": "/shop-showcase/videos/pain-street-solve-1080p.mp4"
    },
    {
        "id": "pain-visual-proof",
        "title": "材质实证·前后对比测评",
        "category": "痛点解决",
        "duration": "00:44",
        "date": "2026-12-14",
        "likes": 812,
        "description": "用物理动态与流体形态对比替代空洞口号，直观呈现用料质感与设计升级点。",
        "coverUrl": "/shop-showcase/videos/pain-visual-proof-poster.webp",
        "videoUrl": "/shop-showcase/videos/pain-visual-proof-1080p.mp4"
    },
    {
        "id": "talking-ugc-review",
        "title": "居家纪实·口播开箱测评",
        "category": "口播测评",
        "duration": "00:39",
        "date": "2026-12-12",
        "likes": 758,
        "description": "纪实手持镜头建立真实信任感，穿插室内实测与产品细节特写，复刻高转化达人口播节奏。",
        "coverUrl": "/shop-showcase/videos/talking-ugc-review-poster.webp",
        "videoUrl": "/shop-showcase/videos/talking-ugc-review-1080p.mp4"
    },
    {
        "id": "scene-muji-lifestyle",
        "title": "极简生活·香氛氛围种草",
        "category": "场景种草",
        "duration": "00:44",
        "date": "2026-12-11",
        "likes": 1386,
        "description": "日式极简木质空间开场，衔接香氛 MG 动效与时间码广告光影，打造高溢价生活方式感。",
        "coverUrl": "/shop-showcase/videos/scene-muji-lifestyle-poster.webp",
        "videoUrl": "/shop-showcase/videos/scene-muji-lifestyle-1080p.mp4"
    },
    {
        "id": "brand-coffee-film",
        "title": "咖啡奔跑·品牌叙事微电影",
        "category": "品牌大片",
        "duration": "02:19",
        "date": "2026-12-09",
        "likes": 1642,
        "description": "完整两分多钟叙事微电影，示范如何把「一杯咖啡」的日常情绪拍成令人难忘的品牌长片（CC BY 4.0）。",
        "coverUrl": "/shop-showcase/videos/brand-coffee-film-poster.webp",
        "videoUrl": "/shop-showcase/videos/brand-coffee-film-1080p.mp4"
    },
    {
        "id": "brand-charge-cinema",
        "title": "能量觉醒·硬核概念短片",
        "category": "品牌大片",
        "duration": "04:23",
        "date": "2026-12-05",
        "likes": 2156,
        "description": "超过 4 分钟的电影级科幻动作短片，完整起承转合示范 AI/3C/新能源品牌宣言级长片叙事（CC BY 4.0）。",
        "coverUrl": "/shop-showcase/videos/brand-charge-cinema-poster.webp",
        "videoUrl": "/shop-showcase/videos/brand-charge-cinema-1080p.mp4"
    }
];
