package org.jakub.backendapi.services;

/** Scope is thread-confined; the supplied counter is persisted before every HTTP attempt. */
public final class AiRequestBudget implements AutoCloseable {
    private static final ThreadLocal<Runnable> CURRENT = new ThreadLocal<>();
    private final Runnable previous;
    private AiRequestBudget(Runnable consume) { previous = CURRENT.get(); CURRENT.set(consume); }
    public static AiRequestBudget open(Runnable consume) { return new AiRequestBudget(consume); }
    public static AiRequestBudget local() {
        if (CURRENT.get()!=null) return new AiRequestBudget(CURRENT.get());
        var attempts=new java.util.concurrent.atomic.AtomicInteger();
        return new AiRequestBudget(()->{
            if (attempts.get()>=2) throw new org.jakub.backendapi.exceptions.AppException("The two AI attempts have been used.",org.springframework.http.HttpStatus.BAD_GATEWAY);
            attempts.incrementAndGet();
        });
    }
    public static boolean active() { return CURRENT.get() != null; }
    public static void beforeRequest() { var consume = CURRENT.get(); if (consume != null) consume.run(); }
    @Override public void close() { if (previous == null) CURRENT.remove(); else CURRENT.set(previous); }
}
