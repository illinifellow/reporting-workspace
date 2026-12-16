/**
 * Jest stand-in for CSS Module imports: every class name resolves to itself.
 */
module.exports = new Proxy({}, { get: (_target, key) => key });
