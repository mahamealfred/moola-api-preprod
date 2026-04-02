const openapi = {
  openapi: "3.0.3",
  info: {
    title: "Data Collection Service API",
    version: "1.0.0",
    description: "Data collection and webhook endpoints."
  },
  servers: [
    {
      url: "http://localhost:4009",
      description: "Local development"
    }
  ],
  tags: [
    { name: "Health", description: "Service health checks" },
    { name: "Collection", description: "Collection operations" }
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT"
      }
    }
  },
  paths: {
    "/health": {
      get: {
        tags: ["Health"],
        summary: "Health check",
        responses: {
          "200": { description: "Service health" }
        }
      }
    }
  }
};

export default openapi;
