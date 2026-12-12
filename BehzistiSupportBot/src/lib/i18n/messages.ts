export type Locale = "en" | "fa";

export const LOCALE_STORAGE_KEY = "behzisti-ui-locale";

export type Messages = {
  nav: {
    launchGuide: string;
    overview: string;
    profile: string;
    skills: string;
    knowledge: string;
    departments: string;
    playground: string;
    howItWorks: string;
    copilot: string;
    settings: string;
    aiAgent: string;
    login: string;
    logout: string;
    signedInAs: string;
  };
  howItWorks: {
    title: string;
    description: string;
    activeProvider: string;
    refresh: string;
    openPlayground: string;
    pipelineTitle: string;
    recentTraces: string;
    loading: string;
    emptyTraces: string;
    stepDetail: string;
    selectTrace: string;
    session: string;
    provider: string;
    model: string;
    duration: string;
    status: string;
    handoff: string;
    pipelineLabel: string;
  };
  departmentsPage: {
    title: string;
    description: string;
    crumbBots: string;
    crumbBot: string;
    crumbTeam: string;
    tabMembers: string;
    tabDepartments: string;
    tabDistribution: string;
    tabHours: string;
    teams: string;
    members: string;
    addDepartment: string;
    addTeam: string;
    addOperator: string;
    deletedOperators: string;
    searchPlaceholder: string;
    newDepartmentPlaceholder: string;
    newTeamPlaceholder: string;
    emptyDepartments: string;
    emptyMembers: string;
    emptyDeleted: string;
    colName: string;
    colRole: string;
    colEmail: string;
    colPerformance: string;
    colActions: string;
    noEmail: string;
    role: string;
    accessHint: string;
    saveAccess: string;
    edit: string;
    remove: string;
    restore: string;
    close: string;
    load: string;
    rowsPerPage: string;
    pageOf: string;
    pagePrev: string;
    pageNext: string;
    distributionTitle: string;
    distributionHint: string;
    modeSharedQueue: string;
    modeSharedQueueDesc: string;
    modeLeastLoaded: string;
    modeLeastLoadedDesc: string;
    modeManualOnly: string;
    modeManualOnlyDesc: string;
    maxChatsLabel: string;
    maxChatsHint: string;
    hoursEnabled: string;
    hoursHint: string;
    saveHours: string;
    days: Record<"sat" | "sun" | "mon" | "tue" | "wed" | "thu" | "fri", string>;
    loadError: string;
    saveError: string;
    saved: string;
    deptTabIntro: string;
    newDepartment: string;
    firstDepartment: string;
    emptyDeptTitle: string;
    emptyDeptDesc: string;
    howDeptWork: string;
    howDeptRoutingQ: string;
    howDeptRoutingA: string;
    howDeptVisibilityQ: string;
    howDeptVisibilityA: string;
    howDeptAiQ: string;
    howDeptAiA: string;
    howDeptNoneQ: string;
    howDeptNoneA: string;
    modalTitle: string;
    deptNameLabel: string;
    aiReplyTitle: string;
    aiReplyDesc: string;
    deptMembers: string;
    selectedCount: string;
    noMemberSelected: string;
    searchColleague: string;
    searchColleagueHint: string;
    noOperatorsYet: string;
    membersFootnote: string;
    save: string;
    cancel: string;
    closeModal: string;
    memberCount: string;
    aiOn: string;
    aiOff: string;
  };
  knowledge: {
    title: string;
    needsSetup: string;
    ready: string;
    all: string;
    websites: string;
    files: string;
    articles: string;
    faq: string;
    newSource: string;
    addSource: string;
    loading: string;
    emptyTitle: string;
    emptyDesc: string;
    websiteSoon: string;
    circularHint: string;
    lawHint: string;
    faqHint: string;
    refreshSources: string;
    refreshHint: string;
    close: string;
    colName: string;
    colLastUpdated: string;
    colAddedBy: string;
    colActions: string;
    addedBySystem: string;
    viewSource: string;
    removeSource: string;
    noDate: string;
    pagePrev: string;
    pageNext: string;
    pageOf: string;
    rowsPerPage: string;
    addSourceMenu: string;
    addWebsite: string;
    addFile: string;
    addArticle: string;
    addFaq: string;
    addDatabase: string;
    databaseSources: {
      title: string;
      description: string;
      addConnection: string;
      empty: string;
      loading: string;
      name: string;
      endpoint: string;
      endpointHint: string;
      host: string;
      connected: string;
      cachedOffline: string;
      disconnected: string;
      enabled: string;
      disabled: string;
      enable: string;
      settings: string;
      sync: string;
      syncing: string;
      syncedCases: string;
      lastSync: string;
      neverSynced: string;
      test: string;
      testing: string;
      save: string;
      cancel: string;
      remove: string;
      removeConfirm: string;
      credentials: string;
      credentialsHint: string;
      historicalWarning: string;
      testSuccess: string;
    };
  };
  playground: {
    title: string;
    needsSetup: string;
    ready: string;
    chooseScenario: string;
    chooseScenarioDesc: string;
    suggested: string;
    knowledgeGaps: string;
    icfFaq: string;
    noSuggestedTitle: string;
    noSuggestedDesc: string;
    noGapsTitle: string;
    noGapsDesc: string;
    noIcfTitle: string;
    noIcfDesc: string;
    loadingSuggestions: string;
    welcome: string;
    agentName: string;
    writeMessage: string;
    send: string;
    resetChat: string;
    typing: string;
    searching: string;
    thinking: string;
    details: string;
    collapseDetails: string;
    noResponseTitle: string;
    noResponseDesc: string;
    provider: string;
    confidence: string;
    sourcesUsed: string;
    noSourcesMatched: string;
    howItWorks: string;
    totalDuration: string;
    openFullTrace: string;
    expectedAnswer: string;
    modelAnswer: string;
    qualityGap: string;
    overlapScore: string;
    missingTerms: string;
    gapStrong: string;
    gapPartial: string;
    gapWeak: string;
    askIcfHint: string;
    chatHistory: string;
    historyTab: string;
    detailsTab: string;
    historyYou: string;
    historyAssistant: string;
    selectedMessage: string;
    noHistoryTitle: string;
    noHistoryDesc: string;
  };
  profile: {
    name: string;
    status: string;
    acceptingChats: string;
    notAcceptingChats: string;
    language: string;
    toneOfVoice: string;
    answerLength: string;
    customVoice: string;
    editName: string;
    acceptChats: string;
    english: string;
    persian: string;
    allLanguages: string;
    friendly: string;
    professional: string;
    casual: string;
    empathetic: string;
    short: string;
    medium: string;
    long: string;
    uiLanguageHint: string;
  };
  overview: {
    knowledgeSources: string;
    inUse: string;
    knowledgeDesc: string;
    manageKnowledge: string;
    skills: string;
    active: string;
    skillsDesc: string;
    browseSkills: string;
    performanceData: string;
    dateRange: string;
    viewFullReport: string;
    metricResolution: string;
    metricChats: string;
    metricCsat: string;
    metricTransferred: string;
    comparePercent: string;
    compareCount: string;
    knowledgeGaps: string;
    noGapsTitle: string;
    noGapsDesc: string;
    gapsPreviewAlt: string;
  };
  skillsPage: {
    customSkills: string;
    createSkill: string;
    createSkillDesc: string;
    defaultSkills: string;
    setupRequired: string;
    enableSkill: string;
    deleteSkill: string;
    saveSkill: string;
    cancel: string;
    loading: string;
    emptyCustom: string;
    createModalTitle: string;
    titleLabel: string;
    descLabel: string;
    triggersLabel: string;
    replyLabel: string;
    welcomeTitle: string;
    welcomeDesc: string;
    collectTitle: string;
    collectDesc: string;
    ticketsTitle: string;
    ticketsDesc: string;
    transferTitle: string;
    transferDesc: string;
    recommendTitle: string;
    recommendDesc: string;
    workflowTitle: string;
    workflowDesc: string;
  };
  settingsPage: {
    title: string;
    description: string;
    aiProvider: string;
    aiProviderDescription: string;
    ollama: string;
    ollamaDescription: string;
    openai: string;
    openaiDescription: string;
    copilot: string;
    copilotDescription: string;
    connected: string;
    disconnected: string;
    checking: string;
    model: string;
    availableModels: string;
    copilotLoginInstructions: string;
    copilotNotAuthenticated: string;
    providerSelectionNotice: string;
  };
  launchGuide: {
    heading: string;
    createTitle: string;
    createDone: string;
    skillsCount: string;
    skillCollectDetails: string;
    skillTransfer: string;
    skillTickets: string;
    skillGreeting: string;
    createSkill: string;
    seeAllSkills: string;
    activateTitle: string;
    activateDone: string;
    answeringChats: string;
    viewProfile: string;
    trainTitle: string;
    trainIncomplete: string;
    trainDesc: string;
    addWebsite: string;
    addFiles: string;
    channelsTitle: string;
    channelsIncomplete: string;
    connectChannels: string;
    testimonial: string;
    testimonialAuthor: string;
    customerStory: string;
    previewLabel: string;
    resetPreview: string;
    agentSub: string;
    welcomeMessage: string;
    writeMessage: string;
    sendMessage: string;
    quickReply1: string;
    quickReply2: string;
    quickReply3: string;
  };
};

export const messages: Record<Locale, Messages> = {
  en: {
    nav: {
      launchGuide: "Launch guide",
      overview: "My workspace",
      profile: "Profile",
      skills: "Skills",
      knowledge: "Knowledge",
      departments: "Experts & domains",
      playground: "Playground",
      howItWorks: "User guide",
      copilot: "Copilot",
      settings: "Settings",
      aiAgent: "Organizational AI assistant",
      login: "Log in",
      logout: "Log out",
      signedInAs: "Signed in as",
    },
    howItWorks: {
      title: "How the agentic AI works",
      description:
        "Watch the live pipeline: intake → retrieval → lexical draft → LLM → handoff decision. Each Playground or chat reply is recorded as a trace.",
      activeProvider: "Active provider",
      refresh: "Refresh",
      openPlayground: "Open Playground",
      pipelineTitle: "Configured pipeline",
      recentTraces: "Recent runs",
      loading: "Loading traces…",
      emptyTraces: "No traces yet. Ask a question in Playground to see the agent steps.",
      stepDetail: "Selected run — step by step",
      selectTrace: "Select a run on the right to inspect steps.",
      session: "Session",
      provider: "Provider",
      model: "Model",
      duration: "Duration",
      status: "Status",
      handoff: "Handoff suggested",
      pipelineLabel: "Pipeline",
    },
    departmentsPage: {
      title: "Team",
      description: "People who answer alongside the bot and receive handoffs from it.",
      crumbBots: "Bots",
      crumbBot: "Behzisti assistant",
      crumbTeam: "Team",
      tabMembers: "Members",
      tabDepartments: "Departments",
      tabDistribution: "Conversation distribution",
      tabHours: "Business hours",
      teams: "Teams",
      members: "members",
      addDepartment: "Add department",
      addTeam: "Add team",
      addOperator: "Add operator",
      deletedOperators: "Deleted operators",
      searchPlaceholder: "Search operators",
      newDepartmentPlaceholder: "New department name",
      newTeamPlaceholder: "New team name",
      emptyDepartments: "No departments yet.",
      emptyMembers: "No active operators yet.",
      emptyDeleted: "No deleted operators.",
      colName: "Name",
      colRole: "Role",
      colEmail: "Email",
      colPerformance: "Performance",
      colActions: "Actions",
      noEmail: "No email registered",
      role: "Role",
      accessHint: "Changing the role resets access to role defaults. You can then fine-tune permissions.",
      saveAccess: "Save",
      edit: "Edit",
      remove: "Delete",
      restore: "Restore",
      close: "Close",
      load: "Load",
      rowsPerPage: "Rows per page:",
      pageOf: "of",
      pagePrev: "Previous page",
      pageNext: "Next page",
      distributionTitle: "How conversations reach operators",
      distributionHint: "Choose how a handed-off conversation is given to an operator.",
      modeSharedQueue: "Shared queue",
      modeSharedQueueDesc: "All operators see waiting conversations and pick one up.",
      modeLeastLoaded: "Least-loaded operator",
      modeLeastLoadedDesc:
        "Each conversation is assigned automatically to an available operator with the fewest open chats.",
      modeManualOnly: "Manual assignment only",
      modeManualOnlyDesc: "You assign conversations to operators yourself.",
      maxChatsLabel: "Conversations per operator",
      maxChatsHint:
        "Maximum open chats for one operator before auto-distribution skips them (1 to 50).",
      hoursEnabled: "Enforce business hours",
      hoursHint: "Outside these hours, handoff can stay queued until an operator is available.",
      saveHours: "Save business hours",
      days: {
        sat: "Saturday",
        sun: "Sunday",
        mon: "Monday",
        tue: "Tuesday",
        wed: "Wednesday",
        thu: "Thursday",
        fri: "Friday",
      },
      loadError: "Could not load team settings.",
      saveError: "Could not save changes.",
      saved: "Saved.",
      deptTabIntro:
        "Departments belong to the bot, not the widget. Each department has colleagues and appears in the widget start form and conversations.",
      newDepartment: "New department",
      firstDepartment: "Create first department",
      emptyDeptTitle: "You haven’t created a department yet",
      emptyDeptDesc:
        "By creating departments like Sales or Support, chats go straight to the right colleague.",
      howDeptWork: "How do departments work?",
      howDeptRoutingQ: "Who receives the chat?",
      howDeptRoutingA:
        "Only online colleagues in that department, using the same Conversation distribution method. If nobody is online, the chat waits for the department and the customer sees the offline message. Owners and managers can always pick it up.",
      howDeptVisibilityQ: "Who sees what?",
      howDeptVisibilityA:
        "A colleague without “see others’ chats” sees their own chats, unassigned chats in their departments, and chats without a department.",
      howDeptAiQ: "Artificial intelligence",
      howDeptAiA:
        "If enabled, AI answers as usual and on handoff routes the chat to colleagues in the same department.",
      howDeptNoneQ: "Without a department",
      howDeptNoneA: "A chat without a department still reaches all colleagues, as today.",
      modalTitle: "New department",
      deptNameLabel: "Department name",
      aiReplyTitle: "AI answering",
      aiReplyDesc:
        "AI keeps answering this department’s chats as usual, and on handoff the chat goes to colleagues in this department.",
      deptMembers: "Department colleagues",
      selectedCount: "{n} selected",
      noMemberSelected: "Nobody selected yet.",
      searchColleague: "Search colleague",
      searchColleagueHint: "Type a name, username, or email",
      noOperatorsYet:
        "You don’t have a manager or operator yet. Add one from the Members tab first.",
      membersFootnote:
        "Only managers and operators can be added, and each person can belong to several departments. The number next to each person is their list order.",
      save: "Save",
      cancel: "Cancel",
      closeModal: "Close",
      memberCount: "{n} people",
      aiOn: "AI on",
      aiOff: "AI off",
    },
    knowledge: {
      title: "Knowledge",
      needsSetup: "Needs setup",
      ready: "Ready",
      all: "All",
      websites: "Websites",
      files: "Files",
      articles: "Articles",
      faq: "FAQ",
      newSource: "New source",
      addSource: "Add source",
      loading: "Loading internal knowledge…",
      emptyTitle: "Teach your Behzisti assistant",
      emptyDesc:
        "Add your docs, FAQs, or policies. The smart assistant will use this content to answer conversations.",
      websiteSoon: "Coming soon — public or internal docs page",
      circularHint: "data/knowledge/circulars/*.json",
      lawHint: "data/knowledge/laws/*.json",
      faqHint: "FAQ/*.json",
      refreshSources: "Refresh sources",
      refreshHint: "Reload folder after adding JSON files",
      close: "Close",
      colName: "Name",
      colLastUpdated: "Last Updated",
      colAddedBy: "Added by",
      colActions: "Actions",
      addedBySystem: "Behzisti",
      viewSource: "View",
      removeSource: "Remove",
      noDate: "—",
      pagePrev: "Previous",
      pageNext: "Next",
      pageOf: "Page {page} of {totalPages}",
      rowsPerPage: "{from}–{to} of {total}",
      addSourceMenu: "Add source",
      addWebsite: "Website",
      addFile: "File",
      addArticle: "Article",
      addFaq: "FAQ",
      addDatabase: "Database connection",
      databaseSources: {
        title: "Database connections",
        description:
          "Organizational catalog (Didban, Armaghan) stays locked. Add other private knowledge API connections and use the switch to include them for the assistant.",
        addConnection: "Add database connection",
        empty: "No database connections have been added.",
        loading: "Loading database connections…",
        name: "Database name",
        endpoint: "Knowledge API address",
        endpointHint:
          "Private HTTP(S) address of the knowledge database API (localhost or private IP).",
        host: "Server IP",
        connected: "Connected",
        cachedOffline: "Ready (local cache)",
        disconnected: "Disconnected",
        enabled: "On as knowledge source",
        disabled: "Off",
        enable: "Use as knowledge source",
        settings: "Connection settings",
        sync: "Sync",
        syncing: "Syncing…",
        syncedCases: "Records synced",
        lastSync: "Last sync",
        neverSynced: "Not synced yet",
        test: "Test connection",
        testing: "Testing…",
        save: "Save connection",
        cancel: "Cancel",
        remove: "Remove connection",
        removeConfirm: "Remove this connection and its local synced index?",
        credentials: "Database credentials",
        credentialsHint:
          "SQL credentials stay on the database API server. This app does not store or show them.",
        historicalWarning:
          "Review access before enabling a database source for answers.",
        testSuccess: "Knowledge API is reachable.",
      },
    },
    playground: {
      title: "Playground",
      needsSetup: "Needs setup",
      ready: "Ready",
      chooseScenario: "Choose testing scenario",
      chooseScenarioDesc:
        "Start with a suggested question, view and improve knowledge gaps, or write your own message.",
      suggested: "Suggested",
      knowledgeGaps: "Quality gaps",
      icfFaq: "FAQ",
      noSuggestedTitle: "No suggested questions",
      noSuggestedDesc:
        "We couldn't suggest questions based on your assistant's knowledge. Write your own message to test it.",
      noGapsTitle: "No quality gaps yet",
      noGapsDesc:
        "Ask a FAQ from FAQ/ (or uploads). After each answer we compare the expected answer with what the model said.",
      noIcfTitle: "No FAQ found (FAQ/ or uploads)",
      noIcfDesc:
        "Publish PDF/Excel/text uploads in Knowledge (with extracted text), then refresh Playground.",
      loadingSuggestions: "Loading suggestions…",
      welcome:
        "Good evening! Welcome to our preview chat—we're glad you're here. How can I help you today?",
      agentName: "Behzisti Smart Assistant",
      writeMessage: "Write a message…",
      send: "Send message",
      resetChat: "Reset chat",
      typing: "Typing…",
      searching: "Searching knowledge…",
      thinking: "Thinking…",
      details: "Details",
      collapseDetails: "Collapse details panel",
      noResponseTitle: "No response to analyze yet",
      noResponseDesc: "Send a message to see how Behzisti Smart Assistant answers and makes decisions.",
      provider: "Provider",
      confidence: "Confidence",
      sourcesUsed: "Sources used",
      noSourcesMatched: "No knowledge sources matched.",
      howItWorks: "How it worked",
      totalDuration: "Total",
      openFullTrace: "Open full How it works",
      expectedAnswer: "Expected answer",
      modelAnswer: "Model answer",
      qualityGap: "Quality gap",
      overlapScore: "Overlap",
      missingTerms: "Missing expected terms",
      gapStrong: "Strong match",
      gapPartial: "Partial match",
      gapWeak: "Weak match",
      askIcfHint:
        "Click a FAQ from FAQ/*.json (or mined uploads) to ask the chat and assess answer quality.",
      chatHistory: "Chat history",
      historyTab: "History",
      detailsTab: "Analysis",
      historyYou: "You",
      historyAssistant: "Assistant",
      selectedMessage: "Selected message",
      noHistoryTitle: "No chat history yet",
      noHistoryDesc: "Send a message in the playground chat to build history here.",
    },
    profile: {
      name: "Name",
      status: "Status",
      acceptingChats: "Accepting chats",
      notAcceptingChats: "Not accepting chats",
      language: "Language",
      toneOfVoice: "Tone of voice",
      answerLength: "Answer length",
      customVoice: "Custom voice",
      editName: "Edit name",
      acceptChats: "Accept chats",
      english: "English",
      persian: "Persian",
      allLanguages: "All languages",
      friendly: "Friendly",
      professional: "Professional",
      casual: "Casual",
      empathetic: "Empathetic",
      short: "Short",
      medium: "Medium",
      long: "Long",
      uiLanguageHint: "Changes the app language and direction (LTR/RTL).",
    },
    overview: {
      knowledgeSources: "Knowledge sources",
      inUse: "in use",
      knowledgeDesc: "Add sources that teach your assistant to answer your way.",
      manageKnowledge: "Manage knowledge",
      skills: "Skills",
      active: "active",
      skillsDesc: "Add custom skills and your assistant resolves more chats on its own.",
      browseSkills: "Browse skills",
      performanceData: "Performance data",
      dateRange: "12–18 Nov vs 5–11 Nov",
      viewFullReport: "View full report",
      metricResolution: "AI resolution rate",
      metricChats: "Assistant chats",
      metricCsat: "Assistant CSAT score",
      metricTransferred: "Transferred chats",
      comparePercent: "vs 0% for previous period",
      compareCount: "vs 0 for previous period",
      knowledgeGaps: "Knowledge gaps",
      noGapsTitle: "No gaps so far.",
      noGapsDesc:
        "When one appears, teach your assistant once and it'll handle similar questions automatically.",
      gapsPreviewAlt: "Knowledge gaps preview",
    },
    skillsPage: {
      customSkills: "Custom skills",
      createSkill: "Create skill",
      createSkillDesc: "Tell your assistant when to act and what to do.",
      defaultSkills: "Default skills",
      setupRequired: "Setup required",
      enableSkill: "Enable skill",
      deleteSkill: "Remove skill",
      saveSkill: "Save",
      cancel: "Cancel",
      loading: "Loading skills…",
      emptyCustom: "No custom skills yet.",
      createModalTitle: "New custom skill",
      titleLabel: "Title",
      descLabel: "Description",
      triggersLabel: "Trigger keywords (comma-separated)",
      replyLabel: "Reply when triggered",
      welcomeTitle: "Send welcome message",
      welcomeDesc: "Send a predefined or context-based welcome message when a chat starts.",
      collectTitle: "Visitor contact details",
      collectDesc:
        "Show the visitor contact form at chat start. Toggle from Skills or the chat + menu.",
      ticketsTitle: "Handle tickets",
      ticketsDesc: "Read, create, and update tickets when a chat needs follow-up.",
      transferTitle: "Transfer to human",
      transferDesc: "Transfer chats to a teammate on request or if the assistant can't help.",
      recommendTitle: "Suggest services",
      recommendDesc: "Suggest related services based on client needs.",
      workflowTitle: "Workflow & process chart",
      workflowDesc:
        "Show workflow charts and Start forms for process questions (e.g. ICF commissions).",
    },
    settingsPage: {
      title: "Settings",
      description: "Choose the AI provider used by conversations in this application.",
      aiProvider: "AI provider",
      aiProviderDescription: "Choose local Ollama, an OpenAI-compatible endpoint, or GitHub Copilot.",
      ollama: "Ollama",
      ollamaDescription: "Run a model on your local Ollama service.",
      openai: "OpenAI-compatible",
      openaiDescription: "Use a remote OpenAI-compatible API (for example Ollama /v1).",
      copilot: "GitHub Copilot",
      copilotDescription: "Generate answers with GitHub Copilot models.",
      connected: "Connected",
      disconnected: "Not connected",
      checking: "Checking…",
      model: "Model",
      availableModels: "Available models",
      copilotLoginInstructions:
        "To connect Copilot, sign in with an eligible GitHub Copilot account on the computer running this app. Run `copilot login` in a terminal as the same Windows user as the app.",
      copilotNotAuthenticated: "GitHub Copilot is not authenticated.",
      providerSelectionNotice:
        "Provider selection is shared by the app. When Copilot is selected, user questions and retrieved knowledge are sent to GitHub. If the selected provider is disconnected, chat requests show an error instead of silently switching models.",
    },
    launchGuide: {
      heading: "Launch Behzisti Smart Assistant",
      createTitle: "Create Behzisti Smart Assistant",
      createDone: "Create Behzisti Smart Assistant — done",
      skillsCount: "4 skills",
      skillCollectDetails: "Visitor contact details",
      skillTransfer: "Transfer chats to humans",
      skillTickets: "Handle tickets",
      skillGreeting: "Send personalized greeting",
      createSkill: "Create skill",
      seeAllSkills: "See all skills",
      activateTitle: "Activate Behzisti Smart Assistant",
      activateDone: "Activate Behzisti Smart Assistant — done",
      answeringChats: "Answering chats",
      viewProfile: "View profile",
      trainTitle: "Train on your website or files",
      trainIncomplete: "Train on your website or files — incomplete",
      trainDesc: "Most teams hit 80% resolution rates from their website alone.",
      addWebsite: "Add website",
      addFiles: "Add files",
      channelsTitle: "Connect your channels",
      channelsIncomplete: "Connect your channels — incomplete",
      connectChannels: "Connect channels",
      testimonial:
        "We’re resolving over 80% of customer queries without human intervention, while maintaining strong customer satisfaction.",
      testimonialAuthor: "Alexandra at",
      customerStory: "Customer story",
      previewLabel: "Behzisti Smart Assistant preview",
      resetPreview: "Reset preview",
      agentSub: "Smart assistant",
      welcomeMessage:
        "Good morning! Welcome to our preview chat—it’s great to have you here. How can I assist you today?",
      writeMessage: "Write a message…",
      sendMessage: "Send message",
      quickReply1: "What services does Behzisti provide?",
      quickReply2: "How can I contact support?",
      quickReply3: "Where can I find more information?",
    },
  },
  fa: {
    nav: {
      launchGuide: "راهنمای راه‌اندازی",
      overview: "فضای کاری من",
      profile: "پروفایل",
      skills: "مهارت‌ها",
      knowledge: "منابع دانش",
      departments: "مدیریت کارشناسان و حوزه‌ها",
      playground: "آزمون کیفیت پاسخ ها",
      howItWorks: "راهنمای استفاده",
      copilot: "دستیار کارشناس",
      settings: "تنظیمات",
      aiAgent: "دستیار هوش سازمانی",
      login: "ورود",
      logout: "خروج",
      signedInAs: "وارد شده به عنوان",
    },
    howItWorks: {
      title: "چگونه هوش مصنوعی عامل‌محور کار می‌کند",
      description:
        "خط لوله زنده را ببینید: دریافت → بازیابی دانش → پاسخ واژگانی → مدل زبانی → تصمیم ارجاع. هر پاسخ در آزمون کیفیت به‌صورت ردپا ذخیره می‌شود.",
      activeProvider: "ارائه‌دهنده فعال",
      refresh: "بازخوانی",
      openPlayground: "باز کردن آزمون کیفیت",
      pipelineTitle: "خط لوله پیکربندی‌شده",
      recentTraces: "اجراهای اخیر",
      loading: "در حال بارگذاری ردپاها…",
      emptyTraces: "هنوز ردپایی نیست. در آزمون کیفیت یک سؤال بپرسید تا گام‌های عامل دیده شود.",
      stepDetail: "اجرای انتخاب‌شده — گام‌به‌گام",
      selectTrace: "یک اجرا را از سمت راست انتخاب کنید.",
      session: "جلسه",
      provider: "ارائه‌دهنده",
      model: "مدل",
      duration: "مدت",
      status: "وضعیت",
      handoff: "پیشنهاد ارجاع",
      pipelineLabel: "خط لوله",
    },
    departmentsPage: {
      title: "تیم",
      description: "افرادی که کنار ربات جواب می‌دهند و ربات به آن‌ها ارجاع می‌دهد.",
      crumbBots: "ربات‌ها",
      crumbBot: "دستیار بهزیستی",
      crumbTeam: "تیم",
      tabMembers: "اعضا",
      tabDepartments: "دپارتمان‌ها",
      tabDistribution: "توزیع گفتگو",
      tabHours: "ساعت پاسخگویی",
      teams: "تیم‌ها",
      members: "عضو",
      addDepartment: "دپارتمان تازه",
      addTeam: "افزودن تیم",
      addOperator: "افزودن اپراتور",
      deletedOperators: "اپراتورهای حذف‌شده",
      searchPlaceholder: "جستجوی اپراتور",
      newDepartmentPlaceholder: "نام اداره جدید",
      newTeamPlaceholder: "نام تیم جدید",
      emptyDepartments: "هنوز اداره‌ای تعریف نشده است.",
      emptyMembers: "هنوز اپراتور فعالی ثبت نشده است.",
      emptyDeleted: "اپراتور حذف‌شده‌ای وجود ندارد.",
      colName: "نام",
      colRole: "نقش",
      colEmail: "ایمیل",
      colPerformance: "عملکرد",
      colActions: "عملیات",
      noEmail: "ایمیلی ثبت نشده است",
      role: "نقش",
      accessHint:
        "با تغییر نقش، دسترسی‌ها به پیش‌فرض همان نقش برمی‌گردند؛ سپس می‌توانید دسترسی‌ها را ریزتنظیم کنید.",
      saveAccess: "ذخیره",
      edit: "ویرایش",
      remove: "حذف",
      restore: "بازیابی",
      close: "بستن",
      load: "بار کاری",
      rowsPerPage: "در هر صفحه:",
      pageOf: "از",
      pagePrev: "صفحه قبل",
      pageNext: "صفحه بعد",
      distributionTitle: "نحوه رسیدن گفتگو به اپراتور",
      distributionHint: "مشخص کنید گفتگوی ارجاع‌شده چگونه به اپراتور داده شود.",
      modeSharedQueue: "صف مشترک",
      modeSharedQueueDesc: "همه اپراتورها گفتگوهای در انتظار را می‌بینند و یکی را برمی‌دارند.",
      modeLeastLoaded: "اپراتور با کمترین گفتگو",
      modeLeastLoadedDesc:
        "هر گفتگو خودکار به اپراتور در دسترسی که کمترین گفتگوی باز را دارد داده می‌شود.",
      modeManualOnly: "فقط تخصیص دستی",
      modeManualOnlyDesc: "گفتگوها را خودتان به اپراتورها اختصاص می‌دهید.",
      maxChatsLabel: "تعداد گفتگو برای هر اپراتور",
      maxChatsHint:
        "حداکثر گفتگوی باز یک اپراتور، قبل از آنکه توزیع خودکار او را نادیده بگیرد (۱ تا ۵۰).",
      hoursEnabled: "اعمال ساعت پاسخگویی",
      hoursHint: "خارج از این ساعات، ارجاع می‌تواند تا آزاد شدن کارشناس در صف بماند.",
      saveHours: "ذخیره ساعت پاسخگویی",
      days: {
        sat: "شنبه",
        sun: "یکشنبه",
        mon: "دوشنبه",
        tue: "سه‌شنبه",
        wed: "چهارشنبه",
        thu: "پنجشنبه",
        fri: "جمعه",
      },
      loadError: "بارگذاری تنظیمات تیم ممکن نشد.",
      saveError: "ذخیره تغییرات ممکن نشد.",
      saved: "ذخیره شد.",
      deptTabIntro:
        "دپارتمان‌ها مال ربات‌اند، نه ویجت. هر دپارتمان چند همکار دارد و در فرم شروع ویجت و در گفتگوها دیده می‌شود.",
      newDepartment: "دپارتمان تازه",
      firstDepartment: "ساخت اولین دپارتمان",
      emptyDeptTitle: "هنوز دپارتمانی نساخته‌اید",
      emptyDeptDesc:
        "با ساختن دپارتمان‌هایی مثل فروش یا پشتیبانی، گفتگوها مستقیم به همکار مناسب می‌رسند.",
      howDeptWork: "دپارتمان‌ها چطور کار می‌کنند؟",
      howDeptRoutingQ: "گفتگو به چه کسی می‌رسد؟",
      howDeptRoutingA:
        "فقط به همکاران آنلاین همان دپارتمان و با همان روش «توزیع گفتگو». اگر هیچ‌کس آنلاین نباشد، گفتگو برای دپارتمان منتظر می‌ماند و مشتری پیام آفلاین را می‌بیند. مالک و مدیران همیشه می‌توانند آن را بردارند.",
      howDeptVisibilityQ: "چه کسی چه می‌بیند؟",
      howDeptVisibilityA:
        "همکاری که «دیدن گفتگوهای دیگران» را ندارد، گفتگوهای خودش، گفتگوهای بدون همکارِ دپارتمان‌های خودش و گفتگوهای بدون دپارتمان را می‌بیند.",
      howDeptAiQ: "هوش مصنوعی",
      howDeptAiA:
        "اگر روشن باشد مثل همیشه جواب می‌دهد و هنگام ارجاع، گفتگو را به همکاران همان دپارتمان می‌سپارد.",
      howDeptNoneQ: "بدون دپارتمان",
      howDeptNoneA: "گفتگوی بدون دپارتمان مثل امروز به همه‌ی همکاران می‌رسد.",
      modalTitle: "دپارتمان تازه",
      deptNameLabel: "نام دپارتمان",
      aiReplyTitle: "پاسخ‌گویی هوش مصنوعی",
      aiReplyDesc:
        "هوش مصنوعی مثل همیشه به گفتگوهای این دپارتمان جواب می‌دهد و هنگام ارجاع، گفتگو به همکاران همین دپارتمان می‌رسد.",
      deptMembers: "همکاران دپارتمان",
      selectedCount: "{n} نفر انتخاب شده",
      noMemberSelected: "هنوز کسی انتخاب نشده است.",
      searchColleague: "جستجوی همکار",
      searchColleagueHint: "نام، نام کاربری یا ایمیل را بنویسید",
      noOperatorsYet:
        "هنوز مدیر یا اپراتوری ندارید. ابتدا از تب اعضا یکی را اضافه کنید.",
      membersFootnote:
        "فقط مدیران و اپراتورها را می‌شود اضافه کرد و هر نفر می‌تواند در چند دپارتمان باشد. عدد کنار هر نفر، ترتیب او در فهرست است.",
      save: "ذخیره",
      cancel: "انصراف",
      closeModal: "بستن",
      memberCount: "{n} نفر",
      aiOn: "هوش مصنوعی روشن",
      aiOff: "هوش مصنوعی خاموش",
    },
    knowledge: {
      title: "منابع دانش",
      needsSetup: "نیاز به راه‌اندازی",
      ready: "آماده",
      all: "همه",
      websites: "وب‌سایت‌ها",
      files: "فایل‌ها",
      articles: "مقالات",
      faq: "پرسش‌های متداول",
      newSource: "منبع جدید",
      addSource: "افزودن منبع",
      loading: "در حال بارگذاری دانش سازمانی…",
      emptyTitle: "دانش سازمانی را به دستیار بیاموزید",
      emptyDesc:
        "اسناد، پرسش‌های متداول یا سیاست‌ها را اضافه کنید. دستیار هوشمند بهزیستی از این محتوا برای پاسخ به گفتگوها استفاده می‌کند.",
      websiteSoon: "به‌زودی — صفحه مستندات عمومی یا داخلی",
      circularHint: "data/knowledge/circulars/*.json",
      lawHint: "data/knowledge/laws/*.json",
      faqHint: "FAQ/*.json",
      refreshSources: "بازخوانی منابع",
      refreshHint: "پس از افزودن فایل JSON پوشه را دوباره بارگذاری کنید",
      close: "بستن",
      colName: "نام",
      colLastUpdated: "آخرین به‌روزرسانی",
      colAddedBy: "افزوده‌شده توسط",
      colActions: "اقدامات",
      addedBySystem: "بهزیستی",
      viewSource: "مشاهده",
      removeSource: "حذف",
      noDate: "—",
      pagePrev: "قبلی",
      pageNext: "بعدی",
      pageOf: "صفحه {page} از {totalPages}",
      rowsPerPage: "{from}–{to} از {total}",
      addSourceMenu: "افزودن منبع",
      addWebsite: "وب‌سایت",
      addFile: "فایل",
      addArticle: "مقاله",
      addFaq: "پرسش‌های متداول",
      addDatabase: "اتصال پایگاه داده",
      databaseSources: {
        title: "اتصال‌های پایگاه داده",
        description:
          "کاتالوگ سازمانی (دیده‌بان، ارمغان) قفل است. می‌توانید اتصال API دانش خصوصی دیگر اضافه کنید و با سوییچ آن را برای دستیار روشن یا خاموش کنید.",
        addConnection: "افزودن اتصال پایگاه داده",
        empty: "هنوز اتصالی به پایگاه داده اضافه نشده است.",
        loading: "در حال بارگذاری اتصال‌های پایگاه داده…",
        name: "نام پایگاه داده",
        endpoint: "نشانی API دانش",
        endpointHint:
          "نشانی HTTP(S) خصوصی API پایگاه دانش (localhost یا IP داخلی).",
        host: "IP سرور",
        connected: "متصل",
        cachedOffline: "آماده (کش محلی)",
        disconnected: "قطع",
        enabled: "فعال به‌عنوان منبع دانش",
        disabled: "غیرفعال",
        enable: "استفاده به‌عنوان منبع دانش",
        settings: "تنظیمات اتصال",
        sync: "همگام‌سازی",
        syncing: "در حال همگام‌سازی…",
        syncedCases: "رکورد همگام‌شده",
        lastSync: "آخرین همگام‌سازی",
        neverSynced: "هنوز همگام‌سازی نشده",
        test: "آزمایش اتصال",
        testing: "در حال آزمایش…",
        save: "ذخیره اتصال",
        cancel: "لغو",
        remove: "حذف اتصال",
        removeConfirm: "این اتصال و نمایه همگام‌شده محلی آن حذف شود؟",
        credentials: "اعتبارنامه پایگاه داده",
        credentialsHint:
          "اعتبارنامه‌های SQL فقط روی سرور API پایگاه داده می‌مانند؛ این برنامه آن‌ها را ذخیره یا نمایش نمی‌دهد.",
        historicalWarning:
          "پیش از فعال‌سازی منبع پایگاه داده برای پاسخ‌ها، دسترسی را بررسی کنید.",
        testSuccess: "اتصال به API دانش برقرار است.",
      },
    },
    playground: {
      title: "آزمون کیفیت پاسخ ها",
      needsSetup: "نیاز به راه‌اندازی",
      ready: "آماده",
      chooseScenario: "سناریوی آزمایش را انتخاب کنید",
      chooseScenarioDesc:
        "با یک سؤال پیشنهادی شروع کنید، شکاف‌های دانش را ببینید، یا پیام خودتان را بنویسید.",
      suggested: "پیشنهادی",
      knowledgeGaps: "شکاف کیفیت",
      icfFaq: "پرسش‌متداول",
      noSuggestedTitle: "سؤال پیشنهادی نیست",
      noSuggestedDesc:
        "بر اساس دانش فعلی دستیار، سؤالی پیشنهاد نشد. برای آزمایش، پیام خودتان را بنویسید.",
      noGapsTitle: "هنوز شکاف کیفیتی ثبت نشده",
      noGapsDesc:
        "یک پرسش از پوشه FAQ (یا فایل‌های بارگذاری‌شده) بپرسید. بعد از پاسخ، پاسخ موردانتظار با پاسخ مدل مقایسه می‌شود.",
      noIcfTitle: "پرسش‌متداولی یافت نشد (پوشه FAQ یا فایل‌ها)",
      noIcfDesc:
        "فایل‌های PDF/Excel/متن را در دانش منتشر کنید (با متن استخراج‌شده)، سپس پیش‌نمایش را تازه‌سازی کنید.",
      loadingSuggestions: "در حال بارگذاری پیشنهادها…",
      welcome:
        "عصر بخیر! خوش آمدید به چت پیش‌نمایش ما، خیلی خوشحالیم که اینجا هستید. چطور می‌توانم امروز به شما کمک کنم؟",
      agentName: "دستیار هوشمند بهزیستی",
      writeMessage: "پیام بنویسید…",
      send: "ارسال پیام",
      resetChat: "بازنشانی گفتگو",
      typing: "در حال نوشتن…",
      searching: "در حال جستجو در دانش…",
      thinking: "در حال فکر کردن…",
      details: "جزئیات",
      collapseDetails: "بستن پنل جزئیات",
      noResponseTitle: "هنوز پاسخی برای تحلیل نیست",
      noResponseDesc:
        "پیامی بفرستید تا ببینید دستیار هوشمند بهزیستی چگونه پاسخ می‌دهد و تصمیم می‌گیرد.",
      provider: "ارائه‌دهنده",
      confidence: "اطمینان",
      sourcesUsed: "منابع استفاده‌شده",
      noSourcesMatched: "هیچ منبع دانشی مطابقت نداشت.",
      howItWorks: "چگونه کار کرد",
      totalDuration: "مجموع",
      openFullTrace: "مشاهده کامل «چگونه کار می‌کند»",
      expectedAnswer: "پاسخ مورد انتظار",
      modelAnswer: "پاسخ مدل",
      qualityGap: "شکاف کیفیت",
      overlapScore: "هم‌پوشانی",
      missingTerms: "عبارات مورد انتظارِ غایب",
      gapStrong: "تطبیق قوی",
      gapPartial: "تطبیق ناقص",
      gapWeak: "تطبیق ضعیف",
      chatHistory: "تاریخچه گفتگو",
      historyTab: "تاریخچه",
      detailsTab: "تحلیل",
      historyYou: "شما",
      historyAssistant: "دستیار",
      selectedMessage: "پیام انتخاب‌شده",
      noHistoryTitle: "هنوز تاریخچه‌ای نیست",
      noHistoryDesc:
        "در چت آزمون کیفیت پیام بفرستید تا تاریخچه اینجا ساخته شود.",
      askIcfHint:
        "یک پرسش از FAQ/*.json (یا فایل‌های بارگذاری‌شده) را بزنید تا در چت پرسیده شود و کیفیت پاسخ سنجیده شود.",
    },
    profile: {
      name: "نام",
      status: "وضعیت",
      acceptingChats: "پذیرش گفتگو",
      notAcceptingChats: "عدم پذیرش گفتگو",
      language: "زبان",
      toneOfVoice: "لحن گفتار",
      answerLength: "طول پاسخ",
      customVoice: "صدای سفارشی",
      editName: "ویرایش نام",
      acceptChats: "پذیرش گفتگوها",
      english: "انگلیسی",
      persian: "فارسی",
      allLanguages: "همه زبان‌ها",
      friendly: "دوستانه",
      professional: "حرفه‌ای",
      casual: "غیررسمی",
      empathetic: "همدلانه",
      short: "کوتاه",
      medium: "متوسط",
      long: "بلند",
      uiLanguageHint: "زبان و جهت رابط کاربری (چپ‌به‌راست / راست‌به‌چپ) را تغییر می‌دهد.",
    },
    overview: {
      knowledgeSources: "منابع دانش",
      inUse: "در حال استفاده",
      knowledgeDesc: "منابعی اضافه کنید تا دستیار مطابق روش شما پاسخ دهد.",
      manageKnowledge: "مدیریت دانش",
      skills: "مهارت‌ها",
      active: "فعال",
      skillsDesc: "مهارت‌های سفارشی اضافه کنید تا دستیار گفتگوهای بیشتری را خودش حل کند.",
      browseSkills: "مشاهده مهارت‌ها",
      performanceData: "داده‌های عملکرد",
      dateRange: "۱۲–۱۸ آبان در برابر ۵–۱۱ آبان",
      viewFullReport: "مشاهده گزارش کامل",
      metricResolution: "نرخ پاسخ‌گویی خودکار",
      metricChats: "گفتگوهای دستیار",
      metricCsat: "امتیاز رضایت از دستیار",
      metricTransferred: "گفتگوهای منتقل‌شده",
      comparePercent: "در برابر ۰٪ دوره قبل",
      compareCount: "در برابر ۰ دوره قبل",
      knowledgeGaps: "شکاف‌های دانش",
      noGapsTitle: "هنوز شکافی نیست.",
      noGapsDesc:
        "وقتی شکافی ظاهر شود، یک‌بار به دستیار بیاموزید تا سؤالات مشابه را خودش پاسخ دهد.",
      gapsPreviewAlt: "پیش‌نمایش شکاف‌های دانش",
    },
    skillsPage: {
      customSkills: "مهارت‌های سفارشی",
      createSkill: "ایجاد مهارت",
      createSkillDesc: "به دستیار بگویید چه زمانی عمل کند و چه کاری انجام دهد.",
      defaultSkills: "مهارت‌های پیش‌فرض",
      setupRequired: "نیاز به راه‌اندازی",
      enableSkill: "فعال‌سازی مهارت",
      deleteSkill: "حذف مهارت",
      saveSkill: "ذخیره",
      cancel: "انصراف",
      loading: "در حال بارگذاری مهارت‌ها…",
      emptyCustom: "هنوز مهارت سفارشی ندارید.",
      createModalTitle: "مهارت سفارشی جدید",
      titleLabel: "عنوان",
      descLabel: "توضیح",
      triggersLabel: "کلیدواژه‌های فعال‌سازی (با ویرگول)",
      replyLabel: "پاسخ هنگام فعال شدن",
      welcomeTitle: "ارسال پیام خوش‌آمدگویی",
      welcomeDesc: "در شروع گفتگو یک پیام خوش‌آمدگویی از پیش‌تعریف‌شده یا بر اساس زمینه ارسال کند.",
      collectTitle: "اطلاعات تماس مراجع",
      collectDesc:
        "فرم اطلاعات تماس مراجع را در شروع گفتگو نمایش دهد. از صفحه مهارت‌ها یا دکمه + در چت فعال/غیرفعال کنید.",
      ticketsTitle: "مدیریت درخواست‌ها",
      ticketsDesc: "در صورت نیاز به پیگیری، درخواست‌ها را بخواند، ایجاد یا به‌روزرسانی کند.",
      transferTitle: "انتقال به کارشناس",
      transferDesc: "درخواست مراجعین یا ناتوانی دستیار در پاسخ، گفتگو را به کارشناس منتقل کند.",
      recommendTitle: "پیشنهاد خدمات",
      recommendDesc: "بر اساس نیاز مراجعین، خدمات یا موارد مرتبط را پیشنهاد دهد.",
      workflowTitle: "گردش‌کار و نمودار فرآیند",
      workflowDesc:
        "در پرسش‌های مربوط به فرآیند (مثل کمیسیون ICF) نمودار گردش‌کار و فرم شروع را نمایش دهد.",
    },
    settingsPage: {
      title: "تنظیمات",
      description: "ارائه‌دهنده هوش مصنوعی مورد استفاده گفتگوها در این برنامه را انتخاب کنید.",
      aiProvider: "ارائه‌دهنده هوش مصنوعی",
      aiProviderDescription: "Ollama محلی، نقطه پایانی سازگار با OpenAI، یا GitHub Copilot را انتخاب کنید.",
      ollama: "Ollama",
      ollamaDescription: "اجرای مدل از طریق سرویس محلی Ollama.",
      openai: "سازگار با OpenAI",
      openaiDescription: "استفاده از API سازگار با OpenAI (مثلاً Ollama روی /v1).",
      copilot: "GitHub Copilot",
      copilotDescription: "تولید پاسخ با مدل‌های GitHub Copilot.",
      connected: "متصل",
      disconnected: "متصل نیست",
      checking: "در حال بررسی…",
      model: "مدل",
      availableModels: "مدل‌های در دسترس",
      copilotLoginInstructions:
        "برای اتصال Copilot، با حساب واجد شرایط GitHub Copilot در رایانه‌ای که برنامه روی آن اجرا می‌شود وارد شوید. در ترمینال و با همان کاربر ویندوز برنامه، دستور `copilot login` را اجرا کنید.",
      copilotNotAuthenticated: "ورود به GitHub Copilot انجام نشده است.",
      providerSelectionNotice:
        "انتخاب ارائه‌دهنده برای کل برنامه مشترک است. با انتخاب Copilot، پرسش کاربران و اسناد بازیابی‌شده به GitHub فرستاده می‌شود. اگر ارائه‌دهنده انتخاب‌شده قطع باشد، گفتگو خطا می‌دهد و بی‌صدا به مدل دیگری تغییر نمی‌کند.",
    },
    launchGuide: {
      heading: "راه‌اندازی دستیار هوشمند بهزیستی",
      createTitle: "ایجاد دستیار هوشمند بهزیستی",
      createDone: "ایجاد دستیار هوشمند بهزیستی — انجام شد",
      skillsCount: "۴ مهارت",
      skillCollectDetails: "اطلاعات تماس مراجع",
      skillTransfer: "انتقال گفتگو به کارشناس",
      skillTickets: "مدیریت درخواست‌ها",
      skillGreeting: "ارسال پیام خوش‌آمدگویی",
      createSkill: "ایجاد مهارت",
      seeAllSkills: "مشاهده همه مهارت‌ها",
      activateTitle: "فعال‌سازی دستیار هوشمند بهزیستی",
      activateDone: "فعال‌سازی دستیار هوشمند بهزیستی — انجام شد",
      answeringChats: "در حال پاسخ به گفتگوها",
      viewProfile: "مشاهده پروفایل",
      trainTitle: "آموزش با وب‌سایت یا فایل‌ها",
      trainIncomplete: "آموزش با وب‌سایت یا فایل‌ها — ناتمام",
      trainDesc: "بیشتر تیم‌ها فقط با منابع وب‌سایت به نرخ پاسخ‌گویی حدود ۸۰٪ می‌رسند.",
      addWebsite: "افزودن وب‌سایت",
      addFiles: "افزودن فایل",
      channelsTitle: "اتصال کانال‌ها",
      channelsIncomplete: "اتصال کانال‌ها — ناتمام",
      connectChannels: "اتصال کانال‌ها",
      testimonial:
        "بیش از ۸۰٪ پرسش‌های مراجعین بدون دخالت کارشناس پاسخ داده می‌شود و رضایت مخاطبان حفظ می‌گردد.",
      testimonialAuthor: "الکساندرا در",
      customerStory: "داستان مشتری",
      previewLabel: "پیش‌نمایش دستیار هوشمند بهزیستی",
      resetPreview: "بازنشانی پیش‌نمایش",
      agentSub: "دستیار هوشمند",
      welcomeMessage:
        "عصر بخیر! خوش آمدید به چت پیش‌نمایش ما، بسیار خوشحالیم که اینجا هستید. چطور می‌توانم امروز به شما کمک کنم؟",
      writeMessage: "پیام بنویسید…",
      sendMessage: "ارسال پیام",
      quickReply1: "خدمات سازمان بهزیستی چیست؟",
      quickReply2: "چطور با پشتیبانی تماس بگیرم؟",
      quickReply3: "اطلاعات بیشتر را از کجا پیدا کنم؟",
    },
  },
};

export function localeFromProfileLanguage(value: string): Locale | null {
  const v = value.toLowerCase();
  if (v === "persian" || v === "فارسی" || v === "fa") return "fa";
  if (v === "english" || v === "انگلیسی" || v === "en") return "en";
  return null;
}

export function profileLanguageLabel(locale: Locale, t: Messages): string {
  return locale === "fa" ? t.profile.persian : t.profile.english;
}
