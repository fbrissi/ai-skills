<?php

declare(strict_types=1);

namespace Acme\Notifications;

interface Mailer
{
    /** @param array<string, int> $data */
    public function queue(string $template, int $recipientId, array $data): void;
}
